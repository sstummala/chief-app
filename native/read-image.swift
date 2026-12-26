// The Mac's own text reader (Apple Vision, on the device) for a pasted Epic
// screenshot. Picture in on stdin, words with their places out on stdout as
// JSON. No network and no files: the picture is never written anywhere.
// Built by scripts/copy-reader.mjs; run by src/app/api/read-image/route.ts.
import Foundation
import ImageIO
import Vision

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let data = FileHandle.standardInput.readDataToEndOfFile()
guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fail("not an image") }
let width = Double(image.width), height = Double(image.height)

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false // names and numbers must not be "corrected" into words
request.recognitionLanguages = ["en-US"]
do { try VNImageRequestHandler(cgImage: image, options: [:]).perform([request]) } catch { fail("vision failed") }

var words: [[String: Any]] = []
for line in request.results ?? [] {
  guard let best = line.topCandidates(1).first else { continue }
  for word in best.string.split(whereSeparator: { $0.isWhitespace }) {
    guard let box = try? best.boundingBox(for: word.startIndex..<word.endIndex)?.boundingBox else { continue }
    // Vision counts 0...1 from the bottom left; the app counts pixels from the top left.
    words.append([
      "text": String(word),
      "x0": box.minX * width, "x1": box.maxX * width,
      "y0": (1 - box.maxY) * height, "y1": (1 - box.minY) * height,
    ])
  }
}
do { FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: ["words": words])) } catch { fail("no answer") }
