#import "NativeDiagnostics.h"
#import <UIKit/UIKit.h>
#import <mach/mach.h>
#import <sys/resource.h>
#import <sys/sysctl.h>
#import <sys/time.h>
#import <sys/utsname.h>

// Matches the JS stall threshold in jsFps.ts.
static const CFTimeInterval kStallThreshold = 0.1;

@implementation NativeDiagnostics {
  // UIScreen and UIDevice are main-thread APIs, so these are read once in
  // init, which requiresMainQueueSetup runs on the main thread.
  NSInteger _maximumFramesPerSecond;
  BOOL _isPhone;

  // Frame monitoring state. Only touched on the main thread.
  CADisplayLink *_displayLink;
  CFTimeInterval _windowStart;
  CFTimeInterval _lastFrame;
  CFTimeInterval _expectedInterval;
  CFTimeInterval _intervalSum;
  CFTimeInterval _maxFrame;
  NSUInteger _frameCount;
  NSUInteger _dropped;
  NSUInteger _stalls;
}

+ (BOOL)requiresMainQueueSetup
{
  return YES;
}

- (instancetype)init
{
  if (self = [super init]) {
    _maximumFramesPerSecond = UIScreen.mainScreen.maximumFramesPerSecond;
    _isPhone = UIDevice.currentDevice.userInterfaceIdiom == UIUserInterfaceIdiomPhone;
  }
  return self;
}

- (NSNumber *)getBatteryLevel {
  UIDevice *device = [UIDevice currentDevice];
  device.batteryMonitoringEnabled = YES;
  return @(device.batteryLevel);
}

- (NSString *)getBatteryState {
  UIDevice *device = [UIDevice currentDevice];
  device.batteryMonitoringEnabled = YES;
  switch (device.batteryState) {
    case UIDeviceBatteryStateUnplugged:
      return @"unplugged";
    case UIDeviceBatteryStateCharging:
      return @"charging";
    case UIDeviceBatteryStateFull:
      return @"full";
    default:
      return @"unknown";
  }
}

- (NSNumber *)isLowPowerModeEnabled {
  return @([NSProcessInfo processInfo].isLowPowerModeEnabled);
}

- (NSNumber *)getFreeDiskStorage {
  NSURL *home = [NSURL fileURLWithPath:NSHomeDirectory()];
  NSDictionary *values =
      [home resourceValuesForKeys:@[ NSURLVolumeAvailableCapacityForImportantUsageKey ] error:nil];
  NSNumber *available = values[NSURLVolumeAvailableCapacityForImportantUsageKey];
  return available ?: @(-1);
}

- (NSNumber *)getProcessUptime {
  struct kinfo_proc info;
  size_t size = sizeof(info);
  int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()};

  if (sysctl(mib, 4, &info, &size, NULL, 0) != 0) {
    return @(-1);
  }

  struct timeval start = info.kp_proc.p_starttime;
  struct timeval now;
  gettimeofday(&now, NULL);

  double elapsedMs = (now.tv_sec - start.tv_sec) * 1000.0 + (now.tv_usec - start.tv_usec) / 1000.0;
  return @(elapsedMs);
}

- (NSNumber *)getMemoryUsage {
  task_vm_info_data_t info;
  mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
  kern_return_t result = task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count);

  if (result != KERN_SUCCESS) {
    NSLog(@"[NativeDiagnostics] task_info failed: %d", result);
    return @(-1);
  }

  return @(info.phys_footprint);
}

- (NSString *)getThermalState {
  switch ([NSProcessInfo processInfo].thermalState) {
    case NSProcessInfoThermalStateNominal:
      return @"nominal";
    case NSProcessInfoThermalStateFair:
      return @"fair";
    case NSProcessInfoThermalStateSerious:
      return @"serious";
    case NSProcessInfoThermalStateCritical:
      return @"critical";
    default:
      return @"unknown";
  }
}

// Cumulative and stateless, so every caller can work out its own average
// without disturbing anyone else's. Includes threads that have exited.
- (NSNumber *)getProcessCpuTime {
  struct rusage usage;
  if (getrusage(RUSAGE_SELF, &usage) != 0) {
    return @(-1);
  }
  double userMs = usage.ru_utime.tv_sec * 1000.0 + usage.ru_utime.tv_usec / 1000.0;
  double systemMs = usage.ru_stime.tv_sec * 1000.0 + usage.ru_stime.tv_usec / 1000.0;
  return @(userMs + systemMs);
}

// iOS sets ActivePrewarm=1 in the environment of a process it launched ahead
// of time, before the user opened the app.
- (NSNumber *)wasPrewarmed {
  NSString *value = NSProcessInfo.processInfo.environment[@"ActivePrewarm"];
  return @([value isEqualToString:@"1"]);
}

- (NSNumber *)getRefreshRate {
  NSInteger rate = _maximumFramesPerSecond > 0 ? _maximumFramesPerSecond : 60;
  if (rate > 60) {
    // iPhones cap apps at 60 Hz unless they opt in to ProMotion through
    // Info.plist (iPads don't need to), and Low Power Mode caps everyone.
    BOOL optedIn =
        [[NSBundle.mainBundle objectForInfoDictionaryKey:@"CADisableMinimumFrameDurationOnPhone"] boolValue];
    if ((_isPhone && !optedIn) || NSProcessInfo.processInfo.isLowPowerModeEnabled) {
      rate = 60;
    }
  }
  return @(rate);
}

- (NSDictionary *)getDeviceInfo {
  NSString *model = NSProcessInfo.processInfo.environment[@"SIMULATOR_MODEL_IDENTIFIER"];
  if (model == nil) {
    struct utsname systemInfo;
    uname(&systemInfo);
    model = [NSString stringWithCString:systemInfo.machine encoding:NSUTF8StringEncoding];
  }

  NSOperatingSystemVersion os = NSProcessInfo.processInfo.operatingSystemVersion;
  NSString *osVersion = os.patchVersion > 0
      ? [NSString stringWithFormat:@"%ld.%ld.%ld", (long)os.majorVersion, (long)os.minorVersion, (long)os.patchVersion]
      : [NSString stringWithFormat:@"%ld.%ld", (long)os.majorVersion, (long)os.minorVersion];

  NSDictionary *info = NSBundle.mainBundle.infoDictionary;
  return @{
    @"model" : model ?: @"unknown",
    @"manufacturer" : @"Apple",
    @"osVersion" : osVersion,
    @"appVersion" : info[@"CFBundleShortVersionString"] ?: @"unknown",
    @"buildNumber" : info[@"CFBundleVersion"] ?: @"unknown",
    @"bundleId" : NSBundle.mainBundle.bundleIdentifier ?: @"unknown",
  };
}

// Must run on the main thread.
- (void)startWindow:(CADisplayLink *)link {
  _windowStart = link.timestamp;
  _lastFrame = link.timestamp;
  _expectedInterval = link.targetTimestamp - link.timestamp;
  _intervalSum = 0;
  _maxFrame = 0;
  _frameCount = 0;
  _dropped = 0;
  _stalls = 0;
}

- (void)displayLinkTick:(CADisplayLink *)link {
  if (_windowStart == 0) {
    [self startWindow:link];
    return;
  }

  CFTimeInterval frame = link.timestamp - _lastFrame;
  _frameCount++;
  _maxFrame = MAX(_maxFrame, frame);
  if (_expectedInterval > 0) {
    // A frame that took 2.6 intervals means about two refreshes went by
    // without a new frame.
    long intervals = lround(frame / _expectedInterval);
    _dropped += (NSUInteger)MAX(0L, intervals - 1);
  }
  if (frame >= kStallThreshold) {
    _stalls++;
  }

  // The interval the display link is actually running at, which reflects
  // ProMotion, the Info.plist opt-in and Low Power Mode.
  _expectedInterval = link.targetTimestamp - link.timestamp;
  _intervalSum += _expectedInterval;
  _lastFrame = link.timestamp;

  CFTimeInterval elapsed = link.timestamp - _windowStart;
  if (elapsed >= 1.0) {
    double averageInterval = _intervalSum / _frameCount;
    double refreshRate = averageInterval > 0 ? round(1.0 / averageInterval) : 60;
    [self emitOnFrameStats:@{
      @"fps" : @(_frameCount / elapsed),
      @"refreshRate" : @(refreshRate),
      @"maxFrameMs" : @(_maxFrame * 1000.0),
      @"droppedFrames" : @(_dropped),
      @"stalls" : @(_stalls),
    }];
    [self startWindow:link];
  }
}

- (void)startFpsMonitoring {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_displayLink) {
      return;
    }
    self->_windowStart = 0;
    self->_displayLink = [CADisplayLink displayLinkWithTarget:self
                                                     selector:@selector(displayLinkTick:)];
    [self->_displayLink addToRunLoop:[NSRunLoop mainRunLoop]
                             forMode:NSRunLoopCommonModes];
    [[NSNotificationCenter defaultCenter] addObserver:self
                                             selector:@selector(appWillEnterForeground)
                                                 name:UIApplicationWillEnterForegroundNotification
                                               object:nil];
  });
}

- (void)stopFpsMonitoring {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopDisplayLink];
  });
}

// Must run on the main thread.
- (void)stopDisplayLink {
  [[NSNotificationCenter defaultCenter] removeObserver:self
                                                  name:UIApplicationWillEnterForegroundNotification
                                                object:nil];
  [_displayLink invalidate];
  _displayLink = nil;
}

// Frames stop while backgrounded, so start a fresh window instead of
// reporting the whole background period as one huge stall.
- (void)appWillEnterForeground {
  _windowStart = 0;
}

// Called when React tears the module down, e.g. on a JS reload, where the
// useFps cleanup never runs.
- (void)invalidate {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopDisplayLink];
  });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
    return std::make_shared<facebook::react::NativeNativeDiagnosticsSpecJSI>(params);
}

+ (NSString *)moduleName
{
  return @"NativeDiagnostics";
}

@end
