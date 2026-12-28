#import "LibraryFiles.h"

@implementation LibraryFiles {
    NSURL *_directory;
}

- (instancetype)init {
    self = [super init];
    NSURL *support = [NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory
                                                          inDomains:NSUserDomainMask].firstObject;
    _directory = [support URLByAppendingPathComponent:@"library" isDirectory:YES];
    return self;
}

- (id)readName:(NSString *)name error:(NSError **)error {
    NSURL *file = [self fileNamed:name error:error];
    if (!file) return nil;
    NSError *problem;
    NSString *text = [NSString stringWithContentsOfURL:file encoding:NSUTF8StringEncoding error:&problem];
    if (text) return text;
    if ([LibraryFiles isMissing:problem]) return NSNull.null;
    if (error) *error = problem;
    return nil;
}

- (BOOL)writeText:(NSString *)text name:(NSString *)name error:(NSError **)error {
    NSURL *file = [self fileNamed:name error:error];
    if (!file) return NO;
    if (![NSFileManager.defaultManager createDirectoryAtURL:_directory
                                withIntermediateDirectories:YES attributes:nil error:error]) return NO;
    // 原子写入：中途断电也不会损坏原文件。
    return [[text dataUsingEncoding:NSUTF8StringEncoding] writeToURL:file options:NSDataWritingAtomic error:error];
}

- (NSArray<NSString *> *)listWithError:(NSError **)error {
    NSError *problem;
    NSArray *names = [NSFileManager.defaultManager contentsOfDirectoryAtPath:_directory.path error:&problem];
    if (names) return names;
    if ([LibraryFiles isMissing:problem]) return @[];
    if (error) *error = problem;
    return nil;
}

- (BOOL)removeNames:(NSArray<NSString *> *)names error:(NSError **)error {
    for (NSString *name in names) {
        NSURL *file = [self fileNamed:name error:error];
        if (!file) return NO;
        NSError *problem;
        if (![NSFileManager.defaultManager removeItemAtURL:file error:&problem] && ![LibraryFiles isMissing:problem]) {
            if (error) *error = problem;
            return NO;
        }
    }
    return YES;
}

- (NSURL *)fileNamed:(NSString *)name error:(NSError **)error {
    NSString *pattern = @"^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}\\z";
    if ([name rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound) {
        return [_directory URLByAppendingPathComponent:name isDirectory:NO];
    }
    if (error) *error = [NSError errorWithDomain:NSCocoaErrorDomain code:NSFileWriteInvalidFileNameError userInfo:nil];
    return nil;
}

+ (BOOL)isMissing:(NSError *)error {
    return [error.domain isEqual:NSCocoaErrorDomain]
        && (error.code == NSFileReadNoSuchFileError || error.code == NSFileNoSuchFileError);
}

@end
