#import <Foundation/Foundation.h>
#import <Speech/Speech.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static char *mingor_dup_nsstring(NSString *str) {
    if (!str) {
        return NULL;
    }
    const char *utf8 = [str UTF8String];
    if (!utf8) {
        return NULL;
    }
    return strdup(utf8);
}

static BOOL mingor_has_speech_usage_description(void) {
    id desc = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"NSSpeechRecognitionUsageDescription"];
    return (desc != nil && [desc isKindOfClass:[NSString class]] && [(NSString *)desc length] > 0);
}

void mingor_macos_free_cstr(char *ptr) {
    if (ptr != NULL) {
        free(ptr);
    }
}

/// Returns:
/// 0 = NotDetermined, 1 = Denied, 2 = Restricted, 3 = Authorized, -1 = Unavailable/NoInfoPlist
int32_t mingor_macos_speech_auth_status(void) {
    @autoreleasepool {
        if (!mingor_has_speech_usage_description()) {
            return -1;
        }
        SFSpeechRecognizerAuthorizationStatus st = [SFSpeechRecognizer authorizationStatus];
        switch (st) {
            case SFSpeechRecognizerAuthorizationStatusNotDetermined:
                return 0;
            case SFSpeechRecognizerAuthorizationStatusDenied:
                return 1;
            case SFSpeechRecognizerAuthorizationStatusRestricted:
                return 2;
            case SFSpeechRecognizerAuthorizationStatusAuthorized:
                return 3;
            default:
                return 0;
        }
    }
}

/// Requests macOS Speech Recognition TCC authorization safely (never crashes if Info.plist key is absent).
/// Returns 3 when Authorized, 1 Denied, 2 Restricted, 0 NotDetermined/timeout, -1 missing Info.plist.
/// Must be called off the main thread when status is NotDetermined; if invoked on the main thread
/// it triggers authorization asynchronously and returns immediately without deadlocking the UI.
int32_t mingor_macos_request_speech_auth(void) {
    @autoreleasepool {
        if (!mingor_has_speech_usage_description()) {
            return -1;
        }
        SFSpeechRecognizerAuthorizationStatus current = [SFSpeechRecognizer authorizationStatus];
        if (current == SFSpeechRecognizerAuthorizationStatusAuthorized) {
            return 3;
        }
        if (current == SFSpeechRecognizerAuthorizationStatusDenied) {
            return 1;
        }
        if (current == SFSpeechRecognizerAuthorizationStatusRestricted) {
            return 2;
        }

        if ([NSThread isMainThread]) {
            [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus _status) {
                (void)_status;
            }];
            return 0;
        }

        __block SFSpeechRecognizerAuthorizationStatus resolved = current;
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
            resolved = status;
            dispatch_semaphore_signal(sem);
        }];
        dispatch_time_t timeout = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(12 * NSEC_PER_SEC));
        dispatch_semaphore_wait(sem, timeout);

        switch (resolved) {
            case SFSpeechRecognizerAuthorizationStatusAuthorized:
                return 3;
            case SFSpeechRecognizerAuthorizationStatusDenied:
                return 1;
            case SFSpeechRecognizerAuthorizationStatusRestricted:
                return 2;
            default:
                return 0;
        }
    }
}

/// Non-blocking prompt trigger safe to invoke from UI/settings actions without blocking.
void mingor_macos_trigger_speech_auth_async(void) {
    @autoreleasepool {
        if (!mingor_has_speech_usage_description()) {
            return;
        }
        if ([SFSpeechRecognizer authorizationStatus] == SFSpeechRecognizerAuthorizationStatusNotDetermined) {
            [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus _status) {
                (void)_status;
            }];
        }
    }
}

static BOOL mingor_run_recognition_once(
    SFSpeechRecognizer *recognizer,
    NSURL *fileURL,
    BOOL requireOnDevice,
    NSString **outTranscript,
    NSString **outErrMsg,
    BOOL *outNoSpeech
) {
    SFSpeechURLRecognitionRequest *request = [[SFSpeechURLRecognitionRequest alloc] initWithURL:fileURL];
    request.shouldReportPartialResults = NO;
    if (@available(macOS 10.15, *)) {
        request.requiresOnDeviceRecognition = requireOnDevice;
    }
    if (@available(macOS 13.0, *)) {
        request.addsPunctuation = YES;
    }

    __block NSString *bestText = nil;
    __block NSError *taskError = nil;
    __block BOOL finished = NO;
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);

    SFSpeechRecognitionTask *task = [recognizer recognitionTaskWithRequest:request
                                                             resultHandler:^(SFSpeechRecognitionResult * _Nullable result,
                                                                             NSError * _Nullable error) {
        if (result != nil) {
            NSString *candidate = result.bestTranscription.formattedString;
            if (candidate.length > 0) {
                bestText = [candidate copy];
            }
            if (result.isFinal) {
                finished = YES;
                dispatch_semaphore_signal(sem);
                return;
            }
        }
        if (error != nil) {
            taskError = error;
            finished = YES;
            dispatch_semaphore_signal(sem);
        }
    }];

    dispatch_time_t timeout = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(14 * NSEC_PER_SEC));
    long waitRes = dispatch_semaphore_wait(sem, timeout);
    if (waitRes != 0 || !finished) {
        [task cancel];
        if (bestText.length > 0) {
            *outTranscript = bestText;
            return YES;
        }
        *outErrMsg = @"macOS Speech recognition timed out";
        return NO;
    }

    if (bestText.length > 0) {
        *outTranscript = bestText;
        return YES;
    }

    if (taskError != nil) {
        // Apple Speech error code 1110 / 203 often denotes silence / no speech detected
        if (taskError.code == 1110 || taskError.code == 203 ||
            [[taskError.localizedDescription lowercaseString] containsString:@"no speech"]) {
            *outNoSpeech = YES;
            *outTranscript = @"";
            return YES;
        }
        *outErrMsg = taskError.localizedDescription ?: @"macOS Speech recognition error";
        return NO;
    }

    *outTranscript = @"";
    return YES;
}

/// Transcribes a local 16kHz WAV file using Apple's native Speech.framework (preferring on-device offline model).
/// Return codes:
///   0 = success (out_text populated, may be empty string on silence)
///   1 = permission denied / missing Info.plist usage description
///   2 = recognizer unavailable for requested locale
///   3 = transcription error / timeout
int32_t mingor_macos_transcribe_wav(
    const char *wav_path,
    const char *locale_id,
    char **out_text,
    char **out_error,
    int32_t *out_used_on_device
) {
    if (out_text) *out_text = NULL;
    if (out_error) *out_error = NULL;
    if (out_used_on_device) *out_used_on_device = 0;

    @autoreleasepool {
        if (!wav_path || wav_path[0] == '\0') {
            if (out_error) *out_error = mingor_dup_nsstring(@"Empty WAV file path");
            return 3;
        }

        if (!mingor_has_speech_usage_description()) {
            if (out_error) {
                *out_error = mingor_dup_nsstring(
                    @"Missing NSSpeechRecognitionUsageDescription in host bundle; cannot invoke macOS Speech framework."
                );
            }
            return 1;
        }

        int32_t auth = mingor_macos_request_speech_auth();
        if (auth != 3) {
            if (out_error) {
                *out_error = mingor_dup_nsstring(
                    @"未获得 macOS「语音识别」权限，请在 系统设置 → 隐私与安全性 → 语音识别 中允许 Mingor（开发态请允许启动它的终端）。"
                );
            }
            return 1;
        }

        NSString *localeStr = (locale_id && locale_id[0] != '\0')
            ? [NSString stringWithUTF8String:locale_id]
            : @"zh-CN";
        NSLocale *locale = [NSLocale localeWithLocaleIdentifier:localeStr];
        SFSpeechRecognizer *recognizer = [[SFSpeechRecognizer alloc] initWithLocale:locale];
        if (!recognizer) {
            recognizer = [[SFSpeechRecognizer alloc] init];
        }
        if (!recognizer || !recognizer.isAvailable) {
            if (out_error) {
                *out_error = mingor_dup_nsstring(
                    @"macOS 系统语音识别服务当前不可用，请检查「系统设置 → 键盘 → 听写」是否已启用，或切换至云端 STT。"
                );
            }
            return 2;
        }

        NSString *pathStr = [NSString stringWithUTF8String:wav_path];
        NSURL *fileURL = [NSURL fileURLWithPath:pathStr];

        BOOL canOnDevice = NO;
        if (@available(macOS 10.15, *)) {
            canOnDevice = recognizer.supportsOnDeviceRecognition;
        }

        NSString *transcript = nil;
        NSString *errMsg = nil;
        BOOL noSpeech = NO;

        if (canOnDevice) {
            BOOL ok = mingor_run_recognition_once(recognizer, fileURL, YES, &transcript, &errMsg, &noSpeech);
            if (ok) {
                if (out_used_on_device) *out_used_on_device = 1;
                if (out_text) *out_text = mingor_dup_nsstring(transcript ?: @"");
                return 0;
            }
            // Fallback once to Apple dictation service if on-device model asset is not downloaded yet
            transcript = nil;
            errMsg = nil;
            noSpeech = NO;
        }

        BOOL ok = mingor_run_recognition_once(recognizer, fileURL, NO, &transcript, &errMsg, &noSpeech);
        if (ok) {
            if (out_used_on_device) *out_used_on_device = 0;
            if (out_text) *out_text = mingor_dup_nsstring(transcript ?: @"");
            return 0;
        }

        if (out_error) {
            *out_error = mingor_dup_nsstring(errMsg ?: @"macOS Speech recognition failed");
        }
        return 3;
    }
}
