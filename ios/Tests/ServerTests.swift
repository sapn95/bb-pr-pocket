import XCTest
@testable import BBPRPocket

final class ServerTests: XCTestCase {
    func testAcceptsWhatPeoplePaste() {
        let cases = [
            " git.example.com ": "https://git.example.com",
            "https://Git.example.com/dashboard": "https://git.example.com",
            "https://example.com:8443/bitbucket/": "https://example.com:8443/bitbucket",
            "https://example.com:443": "https://example.com",
        ]
        for (typed, base) in cases { XCTAssertEqual(Server(typed)?.base, base) }
        // The origin has to read as the browser writes it.
        XCTAssertEqual(Server("https://bücher.example")?.origin, "https://xn--bcher-kva.example")
        XCTAssertEqual(Server("https://example.com:8443/bitbucket")?.origin, "https://example.com:8443")
    }

    func testRefusesEverythingElse() {
        for typed in ["", "http://git.example.com", "javascript:alert(1)", "https://user@git.example.com", "a b", "a.example:70000"] {
            XCTAssertNil(Server(typed), typed)
        }
    }
}
