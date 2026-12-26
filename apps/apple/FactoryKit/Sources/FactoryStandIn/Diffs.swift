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

  // What `git diff --binary --full-index --no-renames` writes, as the factory calls it.
  static let openingHours = Data(
    """
    diff --git a/images/clock.png b/images/clock.png
    new file mode 100644
    index 0000000000000000000000000000000000000000..6513a6578d06edecb0f01828260ae7d1fb3052c5
    GIT binary patch
    literal 100
    zcmeAS@N?(olHy`uVBq!ia0vp^0wBx*Bp9q_EZ7UAv^`xMLn>}1Cmdk==gep&ulDJ`
    w{VI+rtpbYi3|TU>R9(0dEO;)zoH5Utk>UO6MR6T$5v3sQp00i_>zopr0I?z*9RL6T

    literal 0
    HcmV?d00001

    diff --git a/src/hours.ts b/src/hours.ts
    new file mode 100644
    index 0000000000000000000000000000000000000000..ec77ed1b6a7555f99de20a75351027fe5dd09cc5
    --- /dev/null
    +++ b/src/hours.ts
    @@ -0,0 +1,4 @@
    +import type { Library } from "./library.ts";
    +
    +export const hoursToday = ({ hours }: Library, day = new Date().getDay()): string | undefined =>
    +  hours[day] ?? undefined;
    diff --git a/src/map/pin.ts b/src/map/pin.ts
    index 573a77bd3cd89407014d0a3446d7fde73d4c8344..d9061dc3f1028127d9d44ffa6070d8b462dd49f9 100644
    --- a/src/map/pin.ts
    +++ b/src/map/pin.ts
    @@ -1,7 +1,9 @@
    +import { hoursToday } from "../hours.ts";
     import type { Library } from "../library.ts";
     
     export function pinText(library: Library): string {
    -  return library.name;
    +  const hours = hoursToday(library);
    +  return hours ? `${library.name}, ${hours}` : library.name;
     }
     
     export const pinColor = "teal";

    """.utf8)

  /// It holds a sign that turns text around, which the screen has to show written out.
  static let secondFactor = Data(
    """
    diff --git a/package.json b/package.json
    index 101064fef11f58729af86a46bf404b6bfbbd47df..c451d5f75e3cd0772ffd98312d5ebd0e8cfde6be 100644
    --- a/package.json
    +++ b/package.json
    @@ -6,6 +6,7 @@
         "test": "node --test"
       },
       "dependencies": {
    -    "map-tiles": "5.0.2"
    +    "map-tiles": "5.0.2",
    +    "totp-check": "2.1.0"
       }
     }
    diff --git a/src/account/address.ts b/src/account/address.ts
    index 3a6276f0c5e2d0f0a03b267239a932dca6381a10..9445a78eded785707dd5750807a86ca246f40c6a 100644
    --- a/src/account/address.ts
    +++ b/src/account/address.ts
    @@ -1,13 +1,15 @@
     import { read } from "../read.ts";
     import { store } from "../store.ts";
     import { done, refuse } from "../answers.ts";
    +import { isRight } from "./second-factor.ts";
     
     export const path = "/account/address";
     
     /** Changes the address of a library. */
     export async function changeAddress(request: Request) {
       const { library, address } = await read(request);
    -  if (!request.person) return refuse(401);
    +  if (!request.person) return refuse("sign in first");
    +  if (!(await isRight(request.person, request.code))) return refuse("wrong code");
       await store(library, address);
       return done();
     }
    diff --git a/src/account/second-factor.ts b/src/account/second-factor.ts
    new file mode 100644
    index 0000000000000000000000000000000000000000..00e7c54c2d9fd2d5ba6bde3447f6f2762610935f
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

    """.utf8)

  /// 20,000 lines in 41 files, one line of them 5,000 signs long. Only its ids are not those of the contents.
  static let huge: Data = {
    func head(_ path: String, from old: String, _ part: String) -> String {
      "diff --git a/\(path) b/\(path)\nindex \(old)..\(String(repeating: "2", count: 40)) 100644\n--- a/\(path)\n+++ b/\(path)\n@@ \(part) @@\n"
    }
    var tables = ""
    // Git sorts by name.
    for (path, file) in (0..<40).map({ ("src/generated/table-\($0).ts", $0) }).sorted(by: { $0.0 < $1.0 }) {
      tables += head(path, from: String(repeating: "1", count: 40), "-1,245 +1,247")
      for start in stride(from: 0, to: 245, by: 4) {
        tables += "   // Row \(start) stays as it is.\n"
        let rows = start + 1..<min(start + 4, 245)
        for row in rows { tables += "-  [\(row), \"old value \(row * file)\"],\n" }
        for row in rows { tables += "+  [\(row), \"new value \(row * file)\"],\n" }
      }
      tables += "+  [245, \"one more\"],\n+  [246, \"and one more\"],\n"
    }
    let left = 20_000 - tables.utf8.count(where: { $0 == 10 }) - 5
    // The file was empty before.
    var text = head("src/generated/index.ts", from: "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", "-0,0 +1,\(left)")
    text += "+export const all = \"\(String(repeating: "wide ", count: 1_000))\";\n"
    for row in 1..<left { text += "+export * from \"./table-\(row).ts\";\n" }
    return Data((text + tables).utf8)
  }()
}
#endif
