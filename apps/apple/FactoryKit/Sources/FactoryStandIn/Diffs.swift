// No release has a made-up factory in it.
#if DEBUG
import struct CryptoKit.SHA256
import FactoryModel
import Foundation

enum Diffs {
  static func digest(_ bytes: Data) -> Digest {
    Digest("sha256:" + SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined())
  }
  static func change(_ bytes: Data, commit: String) -> Change {
    Change(commit: commit, digest: digest(bytes), bytes: bytes)
  }

  static let openingHours = Data(
    """
    diff --git a/src/map/pin.ts b/src/map/pin.ts
    index 1a2b3c4..5d6e7f8 100644
    --- a/src/map/pin.ts
    +++ b/src/map/pin.ts
    @@ -1,6 +1,8 @@
    +import { hoursToday } from "../hours.ts";
     import type { Library } from "../library.ts";
     
     export function pinText(library: Library): string {
    -  return library.name;
    +  const hours = hoursToday(library);
    +  return hours ? `${library.name}, ${hours}` : library.name;
     }
     
    diff --git a/src/hours.ts b/src/hours.ts
    new file mode 100644
    index 0000000..9a8b7c6
    --- /dev/null
    +++ b/src/hours.ts
    @@ -0,0 +1,4 @@
    +import type { Library } from "./library.ts";
    +
    +export const hoursToday = ({ hours }: Library, day = new Date().getDay()): string | undefined =>
    +  hours[day] ?? undefined;
    diff --git a/images/clock.png b/images/clock.png
    new file mode 100644
    index 0000000..4c5d6e7
    GIT binary patch
    literal 9
    QcmZQzU|?VX0RR910BZmN

    """.utf8)

  /// It holds a sign that turns text around, which the screen has to show written out.
  static let secondFactor = Data(
    """
    diff --git a/src/account/second-factor.ts b/src/account/second-factor.ts
    new file mode 100644
    index 0000000..1f2e3d4
    --- /dev/null
    +++ b/src/account/second-factor.ts
    @@ -0,0 +1,7 @@
    +import { check } from "totp-check";
    +
    +/** Whether the code belongs to this person and was not used before. */
    +export async function isRight(person: string, code: string): Promise<boolean> {
    +\tconst used = await codesOf(person); // \u{202E}neht dna ereh
    +  return !used.has(code) && check(person, code);
    +}
    diff --git a/src/account/address.ts b/src/account/address.ts
    index 2b3c4d5..6e7f8a9 100644
    --- a/src/account/address.ts
    +++ b/src/account/address.ts
    @@ -14,5 +14,6 @@ export async function changeAddress(request: Request) {
       const { library, address } = await read(request);
    -  if (!request.person) return refuse(401);
    +  if (!request.person) return refuse("sign in first");
    +  if (!(await isRight(request.person, request.code))) return refuse("wrong code");
       await store(library, address);
       return done();
    diff --git a/package.json b/package.json
    index 3c4d5e6..7f8a9b0 100644
    --- a/package.json
    +++ b/package.json
    @@ -8,3 +8,4 @@
       "dependencies": {
    +    "totp-check": "2.1.0",
         "map-tiles": "5.0.2"
       }

    """.utf8)

  /// 20,000 lines in 41 files, one line of them 5,000 signs long.
  static let huge: Data = {
    var text = ""
    for file in 0..<40 {
      let path = "src/generated/table-\(file).ts"
      text += "diff --git a/\(path) b/\(path)\nindex 1111111..2222222 100644\n--- a/\(path)\n+++ b/\(path)\n"
      text += "@@ -1,245 +1,247 @@\n"
      for row in 0..<245 {
        if row % 4 == 0 {
          text += "   // Row \(row) stays as it is.\n"
        } else {
          text += "-  [\(row), \"old value \(row * file)\"],\n+  [\(row), \"new value \(row * file)\"],\n"
        }
      }
      text += "+  [245, \"one more\"],\n+  [246, \"and one more\"],\n"
    }
    let path = "src/generated/index.ts"
    text += "diff --git a/\(path) b/\(path)\nindex 1111111..2222222 100644\n--- a/\(path)\n+++ b/\(path)\n"
    let left = 20_000 - text.utf8.count(where: { $0 == 10 }) - 1
    text += "@@ -0,0 +1,\(left) @@\n+export const all = \"\(String(repeating: "wide ", count: 1_000))\";\n"
    for row in 1..<left { text += "+export * from \"./table-\(row).ts\";\n" }
    return Data(text.utf8)
  }()
}
#endif
