#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#import <Vision/Vision.h>
#include <stdlib.h>
#include <string.h>

static char *mingor_vision_strdup(NSString *s) {
    if (!s) return NULL;
    const char *utf8 = [s UTF8String];
    if (!utf8) return NULL;
    size_t len = strlen(utf8);
    char *copy = (char *)malloc(len + 1);
    if (!copy) return NULL;
    memcpy(copy, utf8, len + 1);
    return copy;
}

void mingor_macos_vision_free_cstr(char *ptr) {
    if (ptr) free(ptr);
}

/**
 * Runs Apple Vision.framework VNRecognizeTextRequest over a captured screen image file.
 * Returns 0 on success with a compact JSON array of recognized text blocks in top-left
 * normalized [0, 1] coordinates: [{"text":"...","confidence":0.95,"nx":0.5,"ny":0.4}, ...]
 */
int32_t mingor_macos_ocr_image_file(
    const char *image_path,
    const char *locale_id,
    char **out_json,
    char **out_error
) {
    if (out_json) *out_json = NULL;
    if (out_error) *out_error = NULL;
    if (!image_path || image_path[0] == '\0') {
        if (out_error) *out_error = mingor_vision_strdup(@"Empty image path for OCR");
        return -1;
    }

    @autoreleasepool {
        NSString *pathStr = [NSString stringWithUTF8String:image_path];
        NSURL *url = [NSURL fileURLWithPath:pathStr];
        if (!url) {
            if (out_error) *out_error = mingor_vision_strdup(@"Invalid image URL for OCR");
            return -1;
        }

        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithURL:url options:@{}];
        if (!handler) {
            if (out_error) *out_error = mingor_vision_strdup(@"Failed creating VNImageRequestHandler");
            return -1;
        }

        __block NSMutableArray<NSDictionary *> *items = [NSMutableArray array];
        __block NSString *reqError = nil;

        VNRecognizeTextRequest *request = [[VNRecognizeTextRequest alloc] initWithCompletionHandler:^(VNRequest *req, NSError *error) {
            if (error) {
                reqError = error.localizedDescription ?: @"Vision OCR failed";
                return;
            }
            for (VNRecognizedTextObservation *obs in req.results) {
                if (![obs isKindOfClass:[VNRecognizedTextObservation class]]) continue;
                VNRecognizedText *top = [[obs topCandidates:1] firstObject];
                if (!top || top.string.length == 0) continue;
                NSString *cleanText = [top.string stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
                if (cleanText.length == 0) continue;

                CGRect box = obs.boundingBox;
                // Convert Vision's bottom-left origin to screen top-left normalized coordinates
                double nx = CGRectGetMidX(box);
                double ny = 1.0 - CGRectGetMidY(box);
                if (nx < 0.0) nx = 0.0;
                if (nx > 1.0) nx = 1.0;
                if (ny < 0.0) ny = 0.0;
                if (ny > 1.0) ny = 1.0;

                [items addObject:@{
                    @"text": cleanText,
                    @"confidence": @(top.confidence),
                    @"nx": @(nx),
                    @"ny": @(ny),
                }];
            }
        }];

        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.usesLanguageCorrection = YES;
        request.minimumTextHeight = 0.008f;

        NSString *wantLang = (locale_id && locale_id[0] != '\0')
            ? [NSString stringWithUTF8String:locale_id]
            : @"zh-Hans";
        NSMutableArray<NSString *> *langs = [NSMutableArray array];
        if ([wantLang hasPrefix:@"zh"]) {
            [langs addObject:@"zh-Hans"];
            [langs addObject:@"zh-Hant"];
            [langs addObject:@"en-US"];
        } else if ([wantLang hasPrefix:@"ja"]) {
            [langs addObject:@"ja-JP"];
            [langs addObject:@"en-US"];
            [langs addObject:@"zh-Hans"];
        } else {
            [langs addObject:@"en-US"];
            [langs addObject:@"zh-Hans"];
        }
        request.recognitionLanguages = langs;

        NSError *performErr = nil;
        BOOL ok = [handler performRequests:@[request] error:&performErr];
        if (!ok || performErr || reqError) {
            NSString *msg = reqError ?: performErr.localizedDescription ?: @"Vision OCR execution failed";
            if (out_error) *out_error = mingor_vision_strdup(msg);
            return -1;
        }

        // Sort top-to-bottom (row band ~2.2% screen height), then left-to-right
        [items sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
            double ay = [a[@"ny"] doubleValue];
            double by = [b[@"ny"] doubleValue];
            if (fabs(ay - by) > 0.022) {
                return ay < by ? NSOrderedAscending : NSOrderedDescending;
            }
            double ax = [a[@"nx"] doubleValue];
            double bx = [b[@"nx"] doubleValue];
            if (ax < bx) return NSOrderedAscending;
            if (ax > bx) return NSOrderedDescending;
            return NSOrderedSame;
        }];

        if (items.count > 160) {
            [items removeObjectsInRange:NSMakeRange(160, items.count - 160)];
        }

        NSError *jsonErr = nil;
        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:items options:0 error:&jsonErr];
        if (!jsonData || jsonErr) {
            if (out_error) *out_error = mingor_vision_strdup(@"Failed serializing OCR JSON");
            return -1;
        }
        NSString *jsonStr = [[NSString alloc] initWithData:jsonData encoding:NSUTF8StringEncoding];
        if (out_json) *out_json = mingor_vision_strdup(jsonStr ?: @"[]");
        return 0;
    }
}

/**
 * Dynamically enumerates installed macOS .app bundles across /Applications,
 * ~/Applications, /System/Applications and /System/Applications/Utilities,
 * returning both canonical bundle name and OS-localized display name (e.g. NeteaseMusic / 网易云音乐).
 */
int32_t mingor_macos_list_installed_apps(char **out_json) {
    if (out_json) *out_json = NULL;
    @autoreleasepool {
        NSFileManager *fm = [NSFileManager defaultManager];
        NSString *homeApps = [NSHomeDirectory() stringByAppendingPathComponent:@"Applications"];
        NSArray<NSString *> *roots = @[
            @"/Applications",
            homeApps,
            @"/System/Applications",
            @"/System/Applications/Utilities",
        ];

        NSMutableArray<NSDictionary *> *apps = [NSMutableArray array];
        NSMutableSet<NSString *> *seenPaths = [NSMutableSet set];

        for (NSString *root in roots) {
            NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:root error:nil];
            if (!entries) continue;
            for (NSString *entry in entries) {
                if (![[entry pathExtension].lowercaseString isEqualToString:@"app"]) continue;
                NSString *fullPath = [root stringByAppendingPathComponent:entry];
                if ([seenPaths containsObject:fullPath]) continue;
                [seenPaths addObject:fullPath];

                NSString *canonicalName = [entry stringByDeletingPathExtension];
                NSString *localizedName = [fm displayNameAtPath:fullPath] ?: canonicalName;
                if ([localizedName.lowercaseString hasSuffix:@".app"]) {
                    localizedName = [localizedName substringToIndex:localizedName.length - 4];
                }
                NSBundle *bundle = [NSBundle bundleWithPath:fullPath];
                NSString *bundleId = bundle.bundleIdentifier ?: @"";

                [apps addObject:@{
                    @"name": canonicalName ?: @"",
                    @"localizedName": localizedName ?: @"",
                    @"bundleId": bundleId,
                    @"path": fullPath,
                }];
            }
        }

        [apps sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
            return [a[@"name"] caseInsensitiveCompare:b[@"name"]];
        }];

        NSData *data = [NSJSONSerialization dataWithJSONObject:apps options:0 error:nil];
        NSString *str = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"[]";
        if (out_json) *out_json = mingor_vision_strdup(str ?: @"[]");
        return 0;
    }
}

/**
 * Posts a genuine macOS system-defined media key event (NX_KEYTYPE_PLAY=16, NEXT=17,
 * PREVIOUS=18, SOUND_UP=0, SOUND_DOWN=1, MUTE=7) via CGEventPost.
 */
int32_t mingor_macos_post_media_key(int32_t nx_key_type) {
    @autoreleasepool {
        NSInteger dataDown = ((NSInteger)nx_key_type << 16) | (0x0A << 8);
        NSInteger dataUp = ((NSInteger)nx_key_type << 16) | (0x0B << 8);

        NSEvent *downEv = [NSEvent otherEventWithType:NSEventTypeSystemDefined
                                             location:NSZeroPoint
                                        modifierFlags:0xA00
                                            timestamp:0
                                         windowNumber:0
                                              context:nil
                                              subtype:8
                                                data1:dataDown
                                                data2:-1];
        NSEvent *upEv = [NSEvent otherEventWithType:NSEventTypeSystemDefined
                                           location:NSZeroPoint
                                      modifierFlags:0xB00
                                          timestamp:0
                                       windowNumber:0
                                            context:nil
                                            subtype:8
                                              data1:dataUp
                                              data2:-1];
        if (!downEv || !upEv) {
            return -1;
        }
        CGEventRef cgDown = [downEv CGEvent];
        CGEventRef cgUp = [upEv CGEvent];
        if (!cgDown || !cgUp) {
            return -1;
        }
        CGEventPost(kCGHIDEventTap, cgDown);
        usleep(18000);
        CGEventPost(kCGHIDEventTap, cgUp);
        return 0;
    }
}
