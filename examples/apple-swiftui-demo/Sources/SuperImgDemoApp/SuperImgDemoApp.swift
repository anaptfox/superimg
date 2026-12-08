import SuperImgDemoKit
import SwiftUI

@main
struct SuperImgDemoApp: App {
    var body: some Scene {
        WindowGroup {
            DemoContentView()
                #if os(macOS)
                .frame(minWidth: 820, minHeight: 740)
                #endif
        }
    }
}
