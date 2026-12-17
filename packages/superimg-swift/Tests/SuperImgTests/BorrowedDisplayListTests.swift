import Foundation
import Testing
@testable import SuperImg

struct BorrowedDisplayListTests {
    // TypeScript encodeDisplayListBinary for a 640 × 360 frame with one text op.
    private let sidl = Data(base64Encoded: """
        U0lETAEAAAAAAAAAAACEQAAAAAAAgHZABAZzYW1wbGUcSW50ZXIsIHN5c3RlbS11aSwgc2Fu\
        cy1zZXJpZgcjMTExODI3IUhlbGxvIGZyb20gYSBib3Jyb3dlZCBidWZmZXIg8J+migEEAAAA\
        AAAAAAAAAAAAAAAAAAAAAAAAAAAA+G9AAAAAAAAAMkAAAQAAAAAAAC5AvAIAADMzMzMzM/M/\
        AgEDAAAAAAAAAAAAAAAAAAAAAAAAAAAAACtAAAAAAAD4b0AAAA==
        """)!

    @Test func unalignedBorrowSurvivesStorageReuse() throws {
        let expected = try DisplayListBinaryDecoder.decode(sidl)
        var storage = [UInt8(0)] + sidl
        let frame = try storage.withUnsafeBytes { bytes in
            try DisplayListBinaryDecoder.decodeBorrowed(UnsafeRawBufferPointer(rebasing: bytes.dropFirst()))
        }
        _ = storage.withUnsafeMutableBytes { $0.initializeMemory(as: UInt8.self, repeating: 0) }
        #expect(frame == expected)
        #expect(frame.width == 640 && frame.height == 360)
        #expect(frame.ops.first?.fontWeight == 700)
        #expect(frame.ops.first?.lines?.first?.text == "Hello from a borrowed buffer 🦊")
    }

    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_CARD"] != nil))
    func sampledFramesAndBinaryCopiesSurviveSeeksAndClose() async throws {
        let env = ProcessInfo.processInfo.environment
        let path = try #require(env["SUPERIMG_RUST_CARD"])
        let scene = try SuperImgPreparedScene(
            program: Data(contentsOf: URL(fileURLWithPath: path)),
            libraryURL: env["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        )
        let request = SuperImgPreparedScene.Request(frame: 15, text: ["headline": "Original headline 🦊"])
        let bytes = try await scene.sampleBinary(request)
        let frame = try await scene.sample(request)
        _ = try await scene.sample(.init(frame: 30, text: ["headline": String(repeating: "replaced ", count: 125)]))
        await scene.close()
        #expect(try DisplayListBinaryDecoder.decode(bytes) == frame)
        let title = frame.ops.first { $0.id == "headline" }?.lines?.map(\.text).joined(separator: " ")
        #expect(title == request.text["headline"])
    }

    @Test func truncatedNumbersAndStringsThrow() {
        for length in 0..<sidl.count {
            #expect(throws: SuperImgError.self) {
                try DisplayListBinaryDecoder.decode(sidl.prefix(length))
            }
        }
        var invalid = sidl
        invalid[26] = 0xff // Start of first UTF-8 string.
        #expect(throws: SuperImgError.self) { try DisplayListBinaryDecoder.decode(invalid) }
    }
}
