import XCTest
@testable import BitbucketPocket

final class ServerTests: XCTestCase {
    func testAcceptsWhatPeoplePaste() {
        let cases = [
            " git.example.com ": "https://git.example.com",
            "https://Git.example.com/dashboard": "https://git.example.com",
            "https://example.com:8443/bitbucket/": "https://example.com:8443/bitbucket",
            "https://example.com:443": "https://example.com",
        ]
        for (typed, base) in cases { XCTAssertEqual(Server(typed)?.base, base) }
        XCTAssertEqual(Server("https://example.com:8443/bitbucket")?.origin, "https://example.com:8443")
    }

    func testRefusesEverythingElse() {
        for typed in ["", "http://git.example.com", "javascript:alert(1)", "https://user@git.example.com", "a b"] {
            XCTAssertNil(Server(typed), typed)
        }
    }
}
