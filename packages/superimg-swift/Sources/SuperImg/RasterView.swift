#if canImport(SwiftUI)
import SwiftUI

/// A directly presented immutable raster. Give the view a finite frame and use
/// .equatable() to skip identical images. The host owns input and the clock.
public struct SuperImgRasterView: View, Equatable {
    public let image: CGImage

    public init(image: CGImage) { self.image = image }

    nonisolated public static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.image === rhs.image
    }

    public var body: some View {
        GeometryReader { proxy in
            if let fit = SuperImgRasterFit(width: image.width, height: image.height, in: proxy.size) {
                Image(decorative: image, scale: 1)
                    .interpolation(.none)
                    .resizable()
                    .frame(width: fit.bounds.width, height: fit.bounds.height)
                    .position(x: fit.bounds.midX, y: fit.bounds.midY)
            }
        }
    }
}
#endif
