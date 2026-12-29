import Foundation
import CoreGraphics
import Vision
import AppKit
import ApplicationServices

// Gate on the exact originating text element. In particular, never replace
// an application's entire AXValue and never emulate paste or Return.
private func guardedEdit(_ parent: pid_t) -> Bool {
    guard AXIsProcessTrusted(), parent > 0,
          let front=NSWorkspace.shared.frontmostApplication,
          front.processIdentifier != parent else { return false }
    let pid=front.processIdentifier
    let app=AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.45)
    func attribute(_ e: AXUIElement, _ k: String) -> CFTypeRef? {
        var value:CFTypeRef?
        guard AXUIElementCopyAttributeValue(e,k as CFString,&value) == .success else {return nil}
        return value
    }
    guard let focus=attribute(app,kAXFocusedUIElementAttribute),
          CFGetTypeID(focus)==AXUIElementGetTypeID() else {return false}
    let field = focus as! AXUIElement
    AXUIElementSetMessagingTimeout(field,0.45)
    func safe() -> Bool {
        guard !front.isTerminated, let current=NSWorkspace.shared.frontmostApplication?.processIdentifier,
              current==pid || current==parent, let selected=attribute(app,kAXFocusedUIElementAttribute),
              CFEqual(selected,field),
              let role=attribute(field,kAXRoleAttribute) as? String,
              role==kAXTextAreaRole || role==kAXTextFieldRole,
              attribute(field,kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole,
              (attribute(field,kAXEnabledAttribute) as? Bool)==true else { return false }
        var write: DarwinBoolean=false
        guard AXUIElementIsAttributeSettable(field,kAXSelectedTextAttribute as CFString,&write) == .success,
              write.boolValue else {return false}
        return AXUIElementIsAttributeSettable(field,kAXSelectedTextRangeAttribute as CFString,&write) == .success && write.boolValue
    }
    func range()->NSRange? {
        guard let v=attribute(field,kAXSelectedTextRangeAttribute), CFGetTypeID(v)==AXValueGetTypeID() else {return nil}
        var r=CFRange(location:0,length:0)
        guard AXValueGetValue(v as! AXValue,.cfRange,&r),r.location>=0,r.length>=0,r.location<=64000,r.length<=48000 else{return nil}
        return NSRange(location:r.location,length:r.length)
    }
    func input()->String? {
        guard let line=readLine(),line.utf8.count<=196608,let data=Data(base64Encoded:line),
              let s=String(data:data,encoding:.utf8),!s.isEmpty,s.utf16.count<=48000,!s.utf8.contains(0) else{return nil}
        return s
    }
    func report(_ state:String){ FileHandle.standardOutput.write(Data((state+"\n").utf8)) }
    func same(_ r:NSRange,_ value:NSString)->Bool{
        guard safe(), range()==r, let current=attribute(field,kAXValueAttribute) as? String else { return false }
        return current.utf16.elementsEqual((value as String).utf16)
    }
    guard safe(),let initial=range(),initial.length>0,
          let source=input(),safe(),range()==initial,
          let before=attribute(field,kAXValueAttribute) as? String,before.utf16.count<=64000,
          NSMaxRange(initial)<=before.utf16.count,
          (before as NSString).substring(with:initial).utf16.elementsEqual(source.utf16) else{return false}
    report("ready")
    guard let update=input(), update != source, same(initial,before as NSString) else{return false}
    if (attribute(field,kAXRoleAttribute) as? String)==kAXTextFieldRole && update.contains(where:{$0.isNewline}){return false}
    let after=(before as NSString).replacingCharacters(in:initial,with:update)
    guard after.utf16.count<=64000,
          AXUIElementSetAttributeValue(field,kAXSelectedTextAttribute as CFString,update as CFString) == .success,
          let caret=range(),same(caret,after as NSString) else{return false}
    report("applied")
    guard readLine()=="undo",same(caret,after as NSString) else{return false}
    var target=CFRange(location:initial.location,length:update.utf16.count)
    guard let ax=AXValueCreate(.cfRange,&target),
          AXUIElementSetAttributeValue(field,kAXSelectedTextRangeAttribute as CFString,ax) == .success,
          same(NSRange(location:target.location,length:target.length),after as NSString),
          AXUIElementSetAttributeValue(field,kAXSelectedTextAttribute as CFString,source as CFString) == .success,
          let end=range(), same(end,before as NSString) else{return false}
    report("restored")
    return true
}

// Vision uses normalized bottom-left coordinates. Convert once here for DOM layout.
struct Line: Encodable {
    let text: String
    let x, y, w, h: Double
}

func main() throws {
    let args = CommandLine.arguments
    if args.count==3 && args[1]=="--edit-selection" {
        guard let parent=Int32(args[2]),guardedEdit(parent) else {exit(6)}
        return
    }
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
