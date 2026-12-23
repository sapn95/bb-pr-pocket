import XCTest
@testable import BBPRPocket

final class NavigationTests: XCTestCase {
    func testOnlyHttpsUnlessAFrameOrAnEmptyWindow() {
        let https = URL(string: "https://example.com")
        let blank = URL(string: "about:blank")
        XCTAssertTrue(mayLoad(https, inFrame: false, inPopup: false))
        for address in ["http://example.com", "msauth://x", "otpauth://totp/a", "data:text/html,a"] {
            XCTAssertFalse(mayLoad(URL(string: address), inFrame: false, inPopup: false), address)
            XCTAssertFalse(mayLoad(URL(string: address), inFrame: false, inPopup: true), address)
            XCTAssertTrue(mayLoad(URL(string: address), inFrame: true, inPopup: false), address)
        }
        XCTAssertFalse(mayLoad(blank, inFrame: false, inPopup: false))
        XCTAssertTrue(mayLoad(blank, inFrame: false, inPopup: true))
    }

    func testNamesAnAddressWithoutItsSecrets() {
        XCTAssertEqual(shortAddress(URL(string: "http://example.com:8080/login?token=x")), "http://example.com:8080")
        XCTAssertEqual(shortAddress(URL(string: "mailto:ann@example.com")), "mailto:")
        XCTAssertEqual(shortAddress(nil), "an empty address")
    }

    func testReopensOnceButNotInALoop() {
        var crashes = Crashes()
        let start = Date(timeIntervalSinceReferenceDate: 0)
        XCTAssertTrue(crashes.mayReopen(at: start))
        XCTAssertFalse(crashes.mayReopen(at: start + 5))
        XCTAssertFalse(crashes.mayReopen(at: start + 25))
        XCTAssertTrue(crashes.mayReopen(at: start + 120))
    }
}
