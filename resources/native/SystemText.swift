import Foundation
import CoreGraphics
import Vision

// Vision uses normalized bottom-left coordinates. Convert once here for DOM layout.
struct Line: Encodable {
    let text: String
    let x, y, w, h: Double
}

func main() throws {
    let args = CommandLine.arguments
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    let languages = try request.supportedRecognitionLanguages()
    if args.count == 2 && args[1] == "--languages" {
        FileHandle.standardOutput.write(try JSONEncoder().encode(languages))
        return
    }
    guard args.count == 4, let width = Int(args[1]), let height = Int(args[2]),
          (1...4096).contains(width), (1...4096).contains(height) else { exit(2) }
    if args[3] == "auto" {
        request.automaticallyDetectsLanguage = true
    } else {
        guard let code=languages.first(where: { $0 == args[3] || $0.hasPrefix(args[3] + "-") })
        else { exit(3) }
        request.recognitionLanguages = [code]
    }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard input.count == width * height * 4,
          let source = CGDataProvider(data:input as CFData),
          let image = CGImage(
            width:width, height:height, bitsPerComponent:8,bitsPerPixel:32,bytesPerRow:width*4,
            space:CGColorSpaceCreateDeviceRGB(),
            bitmapInfo:CGBitmapInfo.byteOrder32Little.union(CGBitmapInfo(rawValue:CGImageAlphaInfo.premultipliedFirst.rawValue)),
            provider:source,decode:nil,shouldInterpolate:false,intent:.defaultIntent
          ) else {exit(4)}
    let handler = VNImageRequestHandler(cgImage:image, options:[:])
    try handler.perform([request])
    let rows = (request.results ?? []).compactMap { item -> Line? in
        guard let text=item.topCandidates(1).first?.string, !text.isEmpty else {return nil}
        let r=item.boundingBox
        return Line(text:text,x:Double(r.minX),y:Double(1-r.maxY),w:Double(r.width),h:Double(r.height))
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(rows))
}

do { try main() } catch { exit(5) }
