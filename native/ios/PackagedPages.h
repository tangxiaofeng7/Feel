#import <WebKit/WebKit.h>

/// 用 feel:// 地址提供打包在 App 里的网页文件，不访问网络。
@interface PackagedPages : NSObject <WKURLSchemeHandler>

@property (class, readonly) NSString *scheme;
@property (class, readonly) NSURL *startPage;

@end
