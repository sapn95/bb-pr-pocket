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

    func testCutsAPastedPageDownToTheContext() {
        let cases = [
            "git.example.com/projects/K/repos/r/browse": "https://git.example.com",
            "https://git.example.com/login?next=/dashboard": "https://git.example.com",
            "https://example.com/bitbucket/users/ann": "https://example.com/bitbucket",
            "https://example.com/git/bitbucket/plugins/servlet/x": "https://example.com/git/bitbucket",
            "https://example.com/git/bitbucket/": "https://example.com/git/bitbucket",
            "https://example.com/bitbucket/scm/k/r.git": "https://example.com/bitbucket",
            "https://example.com/scm": "https://example.com/scm",
            "https://example.com/scm/dashboard": "https://example.com/scm",
            "https://example.com/scm/projects/K": "https://example.com/scm",
        ]
        for (typed, base) in cases { XCTAssertEqual(Server(typed)?.base, base, typed) }
        for page in ["repos", "dashboard", "admin", "account", "profile", "rest"] {
            XCTAssertEqual(Server("example.com/bitbucket/\(page)/x")?.base, "https://example.com/bitbucket", page)
        }
    }

    func testKnowsItsOwnOriginAndPage() throws {
        let server = try XCTUnwrap(Server("https://example.com/bitbucket"))
        XCTAssertTrue(server.owns(scheme: "https", host: "example.com", port: 0))
        XCTAssertTrue(server.owns(scheme: "https", host: "Example.com", port: 443))
        XCTAssertFalse(server.owns(scheme: "http", host: "example.com", port: 0))
        XCTAssertFalse(server.owns(scheme: "https", host: "login.example.com", port: 0))
        XCTAssertFalse(server.owns(scheme: "https", host: "example.com", port: 8443))
        XCTAssertFalse(server.owns(scheme: "", host: "", port: 0))
        XCTAssertTrue(try XCTUnwrap(Server("https://[::1]:8443")).owns(scheme: "https", host: "::1", port: 8443))

        XCTAssertTrue(server.isOwnPage(URL(string: "https://example.com/bitbucket/dashboard#/repos")))
        XCTAssertFalse(server.isOwnPage(URL(string: "https://example.com/bitbucket/login?next=/dashboard")))
        XCTAssertFalse(server.isOwnPage(URL(string: "https://sso.example.org/bitbucket/dashboard")))
        XCTAssertFalse(server.isOwnPage(nil))
    }
}
