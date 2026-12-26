// Lifts the person or garment out of product photos, with the Mac's own Vision framework (macOS 14 or newer).
//   cutout <output folder> <photo>...      writes <photo name>.png, see-through around the subject
import AppKit
import CoreImage
import Vision

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let context = CIContext()
for path in CommandLine.arguments.dropFirst(2) {
    let photo = URL(fileURLWithPath: path)
    let handler = VNImageRequestHandler(url: photo)
    let request = VNGenerateForegroundInstanceMaskRequest()
    do {
        try handler.perform([request])
        guard let found = request.results?.first else { continue }
        let cut = try found.generateMaskedImage(ofInstances: found.allInstances, from: handler, croppedToInstancesExtent: false)
        let out = folder.appendingPathComponent(photo.deletingPathExtension().lastPathComponent + ".png")
        try context.writePNGRepresentation(of: CIImage(cvPixelBuffer: cut), to: out, format: .RGBA8,
                                           colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    } catch {
        FileHandle.standardError.write("\(path): \(error.localizedDescription)\n".data(using: .utf8)!)
    }
}
