#import "PackagedPages.h"

@implementation PackagedPages

+ (NSString *)scheme {
    return @"feel";
}

+ (NSURL *)startPage {
    return [NSURL URLWithString:@"feel://app/index.html"];
}

- (void)webView:(WKWebView *)webView startURLSchemeTask:(id<WKURLSchemeTask>)task {
    NSURL *url = task.request.URL;
    NSString *name = url.lastPathComponent;
    NSURL *file = [[NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"web" isDirectory:YES]
        URLByAppendingPathComponent:name isDirectory:NO];
    NSError *error;
    NSData *data = [NSData dataWithContentsOfURL:file options:0 error:&error];
    if (!data) {
        [task didFailWithError:error];
        return;
    }
    NSDictionary *types = @{
        @"html": @"text/html; charset=utf-8", @"js": @"text/javascript; charset=utf-8",
        @"css": @"text/css; charset=utf-8", @"png": @"image/png",
    };
    NSDictionary *headers = @{
        @"Content-Type": types[name.pathExtension] ?: @"application/octet-stream",
        @"Content-Length": @(data.length).stringValue,
    };
    [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url statusCode:200
                                                        HTTPVersion:@"HTTP/1.1" headerFields:headers]];
    [task didReceiveData:data];
    [task didFinish];
}

- (void)webView:(WKWebView *)webView stopURLSchemeTask:(id<WKURLSchemeTask>)task {
    // 请求在 start 里已同步完成，没有需要取消的工作。
}

@end
