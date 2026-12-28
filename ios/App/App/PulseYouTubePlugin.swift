import Capacitor
import UIKit
import WebKit

@objc(PulseYouTubePlugin)
public class PulseYouTubePlugin: CAPPlugin, CAPBridgedPlugin, WKScriptMessageHandler, WKNavigationDelegate {
    public let identifier = "PulseYouTubePlugin"
    public let jsName = "PulseYouTube"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "mount", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFrame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setInteractive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seekTo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "mute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unMute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setPlaybackRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "destroy", returnType: CAPPluginReturnPromise),
    ]

    private var playerView: WKWebView?
    private var currentTime: Double = 0
    private var duration: Double = 0
    private var playerState: Int = -1
    private var videoId: String = ""
    private var muted: Bool = false

    @objc func mount(_ call: CAPPluginCall) {
        let videoId = call.getString("videoId") ?? ""
        let startSec = call.getDouble("startSec") ?? 0
        let volume = call.getDouble("volume") ?? 85
        let x = call.getDouble("x") ?? 0
        let y = call.getDouble("y") ?? 0
        let w = call.getDouble("w") ?? 320
        let h = call.getDouble("h") ?? 180

        DispatchQueue.main.async {
            self.destroyPlayer()
            self.videoId = videoId
            self.currentTime = startSec
            self.duration = 0
            self.playerState = -1
            self.muted = false

            let config = WKWebViewConfiguration()
            config.allowsInlineMediaPlayback = true
            config.mediaTypesRequiringUserActionForPlayback = []
            config.userContentController.add(self, name: "pulseYT")

            let webView = WKWebView(frame: CGRect(x: x, y: y, width: w, height: h), configuration: config)
            webView.isOpaque = false
            webView.backgroundColor = .black
            webView.scrollView.isScrollEnabled = false
            webView.navigationDelegate = self
            webView.isUserInteractionEnabled = true
            webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"

            if let host = self.bridge?.viewController?.view {
                host.addSubview(webView)
            }

            self.playerView = webView
            let html = self.playerHTML(videoId: videoId, startSec: startSec, volume: volume)
            webView.loadHTMLString(html, baseURL: URL(string: "https://localhost"))
            call.resolve()
        }
    }

    @objc func setFrame(_ call: CAPPluginCall) {
        let x = call.getDouble("x") ?? 0
        let y = call.getDouble("y") ?? 0
        let w = call.getDouble("w") ?? 320
        let h = call.getDouble("h") ?? 180
        DispatchQueue.main.async {
            self.playerView?.frame = CGRect(x: x, y: y, width: w, height: h)
            call.resolve()
        }
    }

    @objc func setInteractive(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async {
            self.playerView?.isUserInteractionEnabled = enabled
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        self.eval("window.pulsePlay && window.pulsePlay()")
        call.resolve()
    }

    @objc func pause(_ call: CAPPluginCall) {
        self.eval("window.pulsePause && window.pulsePause()")
        call.resolve()
    }

    @objc func seekTo(_ call: CAPPluginCall) {
        let seconds = call.getDouble("seconds") ?? 0
        self.eval("window.pulseSeek && window.pulseSeek(\(seconds))")
        call.resolve()
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        let volume = call.getDouble("volume") ?? 85
        self.eval("window.pulseVolume && window.pulseVolume(\(volume))")
        call.resolve()
    }

    @objc func mute(_ call: CAPPluginCall) {
        self.muted = true
        self.eval("window.pulseMute && window.pulseMute()")
        call.resolve()
    }

    @objc func unMute(_ call: CAPPluginCall) {
        self.muted = false
        self.eval("window.pulseUnmute && window.pulseUnmute()")
        call.resolve()
    }

    @objc func setPlaybackRate(_ call: CAPPluginCall) {
        let rate = call.getDouble("rate") ?? 1
        self.eval("window.pulseRate && window.pulseRate(\(rate))")
        call.resolve()
    }

    @objc func getState(_ call: CAPPluginCall) {
        call.resolve([
            "currentTime": self.currentTime,
            "duration": self.duration,
            "state": self.playerState,
            "videoId": self.videoId,
            "muted": self.muted,
        ])
    }

    @objc func destroy(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.destroyPlayer()
            call.resolve()
        }
    }

    public func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        if let time = body["currentTime"] as? Double {
            self.currentTime = time
        }
        if let duration = body["duration"] as? Double {
            self.duration = duration
        }
        if let state = body["state"] as? Int {
            self.playerState = state
        }
        if let videoId = body["videoId"] as? String, !videoId.isEmpty {
            self.videoId = videoId
        }
        if let muted = body["muted"] as? Bool {
            self.muted = muted
        }
        self.notifyListeners("state", data: [
            "currentTime": self.currentTime,
            "duration": self.duration,
            "state": self.playerState,
            "videoId": self.videoId,
            "muted": self.muted,
            "event": body["event"] as? String ?? "tick",
            "error": body["error"] as? Int ?? 0,
        ])
    }

    private func eval(_ js: String) {
        DispatchQueue.main.async {
            self.playerView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func destroyPlayer() {
        self.playerView?.configuration.userContentController.removeScriptMessageHandler(forName: "pulseYT")
        self.playerView?.stopLoading()
        self.playerView?.removeFromSuperview()
        self.playerView = nil
        self.playerState = -1
    }

    private func playerHTML(videoId: String, startSec: Double, volume: Double) -> String {
        let safeId = videoId.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "", options: .regularExpression)
        return """
        <!doctype html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
          <style>
            html, body, #player { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
          </style>
        </head>
        <body>
          <div id="player"></div>
          <script>
            var player = null;
            function post(payload) {
              try { window.webkit.messageHandlers.pulseYT.postMessage(payload); } catch (e) {}
            }
            function snapshot(eventName, errorCode) {
              var data = { event: eventName || 'tick', error: errorCode || 0, currentTime: 0, duration: 0, state: -1, videoId: '', muted: false };
              try {
                if (player) {
                  data.currentTime = player.getCurrentTime() || 0;
                  data.duration = player.getDuration() || 0;
                  data.state = player.getPlayerState();
                  data.muted = !!player.isMuted();
                  var info = player.getVideoData && player.getVideoData();
                  data.videoId = (info && info.video_id) || '';
                }
              } catch (e) {}
              post(data);
            }
            window.pulsePlay = function() { try { player && player.playVideo(); } catch (e) {} };
            window.pulsePause = function() { try { player && player.pauseVideo(); } catch (e) {} };
            window.pulseSeek = function(sec) { try { player && player.seekTo(sec, true); } catch (e) {} };
            window.pulseVolume = function(v) { try { player && player.setVolume(v); } catch (e) {} };
            window.pulseMute = function() { try { player && player.mute(); } catch (e) {} };
            window.pulseUnmute = function() { try { player && player.unMute(); } catch (e) {} };
            window.pulseRate = function(r) { try { player && player.setPlaybackRate(r); } catch (e) {} };
            function createPlayer() {
              player = new YT.Player('player', {
                videoId: '\(safeId)',
                width: '100%',
                height: '100%',
                playerVars: {
                  autoplay: 1,
                  controls: 0,
                  disablekb: 1,
                  fs: 0,
                  iv_load_policy: 3,
                  modestbranding: 1,
                  playsinline: 1,
                  rel: 0,
                  start: \(Int(startSec)),
                  origin: 'https://localhost'
                },
                events: {
                  onReady: function() {
                    try { player.setVolume(\(Int(volume))); player.playVideo(); } catch (e) {}
                    snapshot('ready');
                  },
                  onStateChange: function() { snapshot('state'); },
                  onError: function(ev) { snapshot('error', ev && ev.data ? ev.data : 150); }
                }
              });
              setInterval(function() { snapshot('tick'); }, 150);
            }
            var tag = document.createElement('script');
            tag.src = 'https://www.youtube.com/iframe_api';
            document.head.appendChild(tag);
            window.onYouTubeIframeAPIReady = createPlayer;
          </script>
        </body>
        </html>
        """
    }
}
