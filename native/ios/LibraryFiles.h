#import <Foundation/Foundation.h>

/// 在 App 私有目录里读写网页的数据文件。
@interface LibraryFiles : NSObject

/// 文件不存在时返回 NSNull。其他读取错误返回 nil，不能当作“没有数据”。
- (id)readName:(NSString *)name error:(NSError **)error;
- (BOOL)writeText:(NSString *)text name:(NSString *)name error:(NSError **)error;
- (NSArray<NSString *> *)listWithError:(NSError **)error;
- (BOOL)removeNames:(NSArray<NSString *> *)names error:(NSError **)error;

@end
