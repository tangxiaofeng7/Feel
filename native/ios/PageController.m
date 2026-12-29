#import "PageController.h"
#import <WebKit/WebKit.h>
#import "LibraryFiles.h"
#import "PackagedPages.h"

@interface PageController () <WKNavigationDelegate, WKScriptMessageHandler>
@end

@implementation PageController {
    WKWebView *_webView;
    LibraryFiles *_files;
    /// 串行队列，保证读写按网页发出的顺序执行。
    dispatch_queue_t _queue;
    /// 网页分几次发来的、要导出的内容。只在 _queue 上使用。
    NSMutableData *_exported;
    BOOL _isDark;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    _files = [LibraryFiles new];
    _queue = dispatch_queue_create("cn.txf7.feel.files", DISPATCH_QUEUE_SERIAL);

    WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
    [configuration setURLSchemeHandler:[PackagedPages new] forURLScheme:PackagedPages.scheme];
    [configuration.userContentController addScriptMessageHandler:self name:@"feelHost"];
    // 数据由 LibraryFiles 保存，网页不需要留下缓存或 Cookie。
    configuration.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;

    _webView = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:configuration];
    _webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _webView.navigationDelegate = self;
    _webView.allowsBackForwardNavigationGestures = YES;
    _webView.allowsLinkPreview = NO;
    _webView.opaque = NO;
    // 网页用 env(safe-area-inset-*) 自行避开刘海和底部横条。
    _webView.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    [self.view addSubview:_webView];
    [self setAppearanceIsDark:YES];
    [self openPage];
}

- (UIStatusBarStyle)preferredStatusBarStyle {
    return _isDark ? UIStatusBarStyleLightContent : UIStatusBarStyleDarkContent;
}

- (void)setAppearanceIsDark:(BOOL)isDark {
    _isDark = isDark;
    // 与 src/styles.css 的 --background 一致。
    UIColor *background = isDark
        ? [UIColor colorWithRed:0x0d / 255.0 green:0x0e / 255.0 blue:0x10 / 255.0 alpha:1]
        : [UIColor colorWithRed:0xf3 / 255.0 green:0xf4 / 255.0 blue:0xef / 255.0 alpha:1];
    self.view.backgroundColor = background;
    _webView.backgroundColor = background;
    [self setNeedsStatusBarAppearanceUpdate];
}

#pragma mark - 网页

- (void)openPage {
    [_webView loadRequest:[NSURLRequest requestWithURL:PackagedPages.startPage]];
}

- (void)webView:(WKWebView *)webView
    decidePolicyForNavigationAction:(WKNavigationAction *)action
                    decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    if ([url.scheme isEqual:PackagedPages.scheme]) {
        decide(WKNavigationActionPolicyAllow);
        return;
    }
    // 外部链接交给系统浏览器，App 自身不访问网络。
    if ([url.scheme isEqual:@"https"]) [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
    decide(WKNavigationActionPolicyCancel);
}

/// 系统内存不足时可能结束网页进程。数据都已保存，重新打开页面即可。
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    [self openPage];
}

#pragma mark - 网页发来的操作

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    NSString *body = message.body;
    dispatch_async(_queue, ^{
        NSDictionary *request = [NSJSONSerialization JSONObjectWithData:[body dataUsingEncoding:NSUTF8StringEncoding]
                                                                options:0 error:nil];
        // 读不出内容就得不到编号，也就无从回复。网页只发送 JSON，正常不会发生。
        if (!request) return;
        [self perform:request];
    });
}

- (void)perform:(NSDictionary *)request {
    NSNumber *identifier = request[@"id"];
    NSString *operation = request[@"op"];
    NSError *error;
    id result;
    if ([operation isEqual:@"read"]) {
        result = [_files readName:request[@"name"] error:&error];
    } else if ([operation isEqual:@"write"]) {
        result = [_files writeText:request[@"text"] name:request[@"name"] error:&error] ? NSNull.null : nil;
    } else if ([operation isEqual:@"list"]) {
        result = [_files listWithError:&error];
    } else if ([operation isEqual:@"remove"]) {
        result = [_files removeNames:request[@"names"] error:&error] ? NSNull.null : nil;
    } else if ([operation isEqual:@"appearance"]) {
        BOOL isDark = [request[@"isDark"] boolValue];
        dispatch_async(dispatch_get_main_queue(), ^{ [self setAppearanceIsDark:isDark]; });
        result = NSNull.null;
    } else if ([operation isEqual:@"prepare"]) {
        if ([request[@"isFirst"] boolValue]) _exported = [NSMutableData data];
        [_exported appendData:[request[@"text"] dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:YES]];
        result = NSNull.null;
    } else if ([operation isEqual:@"export"]) {
        // 用户选好去向后再回复。
        [self exportFileNamed:request[@"name"] identifier:identifier];
        return;
    }
    if (result) [self reply:identifier isSuccess:YES result:result];
    else [self reply:identifier isSuccess:NO result:error.localizedDescription ?: @"Unknown operation"];
}

- (void)reply:(NSNumber *)identifier isSuccess:(BOOL)isSuccess result:(id)result {
    NSData *json = [NSJSONSerialization dataWithJSONObject:result options:NSJSONWritingFragmentsAllowed error:nil];
    NSString *value = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    NSString *script = [NSString stringWithFormat:@"window.feelReply(%@,%@,%@)",
                        identifier, isSuccess ? @"true" : @"false", value];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self->_webView evaluateJavaScript:script completionHandler:nil];
    });
}

/// 打开系统分享面板，可存到“文件”、隔空投送或发给其他 App。
- (void)exportFileNamed:(NSString *)name identifier:(NSNumber *)identifier {
    NSData *content = _exported;
    _exported = nil;
    NSFileManager *manager = NSFileManager.defaultManager;
    NSURL *folder = [manager.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
    NSURL *file = [folder URLByAppendingPathComponent:name.lastPathComponent isDirectory:NO];
    NSError *error;
    if (![manager createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:&error]
        || ![content writeToURL:file options:NSDataWritingAtomic error:&error]) {
        [self reply:identifier isSuccess:NO result:error.localizedDescription ?: @"Nothing to export"];
        return;
    }
    dispatch_async(dispatch_get_main_queue(), ^{
        UIActivityViewController *share = [[UIActivityViewController alloc] initWithActivityItems:@[file]
                                                                            applicationActivities:nil];
        // iPad 上分享面板必须指明从哪里弹出。
        share.popoverPresentationController.sourceView = self.view;
        share.popoverPresentationController.sourceRect =
            CGRectMake(CGRectGetMidX(self.view.bounds), CGRectGetMidY(self.view.bounds), 0, 0);
        share.popoverPresentationController.permittedArrowDirections = 0;
        share.completionWithItemsHandler = ^(UIActivityType type, BOOL isCompleted, NSArray *items, NSError *problem) {
            [manager removeItemAtURL:folder error:nil];
            if (problem) [self reply:identifier isSuccess:NO result:problem.localizedDescription];
            else [self reply:identifier isSuccess:YES result:@(isCompleted)];
        };
        [self presentWhenPossible:share];
    });
}

/// 已经打开了别的界面（例如正在选照片）时，系统会忽略新的界面，也不会报告，导出就一直没有结果。所以等它关闭后再打开。
- (void)presentWhenPossible:(UIViewController *)controller {
    if (!self.presentedViewController) {
        [self presentViewController:controller animated:YES completion:nil];
        return;
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 300 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        [self presentWhenPossible:controller];
    });
}

@end
