import XCTest

/// Goes through the accounts by hand. The addresses do not exist, so the page never loads.
/// Needs a simulator without accounts, so delete the app there first.
@MainActor
final class AccountsUITests: XCTestCase {
    private let app = XCUIApplication()

    /// A new runner in CI can be several times slower than a phone. Waiting ends as soon as the
    /// element is there, so a long limit costs no time where things work.
    private let patience: TimeInterval = 60

    override func setUp() async throws { continueAfterFailure = false }

    func testAddsSwitchesRenamesAndDeletes() {
        app.launch()

        // On the first screen, before there is any account.
        expectPrivacyPolicy()
        fill(server: "http://a.invalid", name: "First")
        XCTAssertTrue(app.staticTexts["Enter an https address."].waitForExistence(timeout: patience))
        let server = app.textFields["Bitbucket server"]
        server.tap()
        server.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40) + "a.invalid")
        app.buttons["Save"].tap()

        openList()
        app.buttons["Add account"].tap()
        fill(server: "b.invalid", name: "")
        openList()
        expectChosen("b.invalid")
        XCTAssertFalse(app.buttons["First, a.invalid"].isSelected)
        expectPrivacyPolicy()
        keepPicture("list")

        app.buttons["First, a.invalid"].tap()
        openList()
        expectChosen("First, a.invalid")

        edit("b.invalid")
        let name = app.textFields["Name"]
        XCTAssertTrue(name.waitForExistence(timeout: patience))
        keepPicture("form")
        name.tap()
        name.typeText("Second")
        app.buttons["Save"].tap()

        // Ending the session of the other account leaves the one on screen where it is.
        edit("Second")
        app.buttons["Sign out"].tap()
        XCTAssertTrue(app.navigationBars["Accounts"].waitForExistence(timeout: patience))
        expectChosen("First, a.invalid")
        // So does moving it to another server, which ends its session as well.
        edit("Second")
        let moved = app.textFields["Bitbucket server"]
        XCTAssertTrue(moved.waitForExistence(timeout: patience))
        moved.tap()
        moved.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40) + "c.invalid")
        app.buttons["Save"].tap()
        XCTAssertTrue(app.navigationBars["Accounts"].waitForExistence(timeout: patience))
        expectChosen("First, a.invalid")
        XCTAssertFalse(app.buttons["Second, c.invalid"].isSelected)

        delete("Second")
        XCTAssertTrue(app.buttons["Edit First"].waitForExistence(timeout: patience))
        XCTAssertFalse(app.buttons["Edit Second"].exists)
        delete("First")
        // Without an account the app asks for one.
        XCTAssertTrue(app.navigationBars["Add account"].waitForExistence(timeout: patience))
    }

    private func fill(server: String, name: String) {
        let field = app.textFields["Bitbucket server"]
        XCTAssertTrue(field.waitForExistence(timeout: patience))
        field.tap()
        field.typeText(server)
        if !name.isEmpty {
            app.textFields["Name"].tap()
            app.textFields["Name"].typeText(name)
        }
        app.buttons["Save"].tap()
    }

    /// The page does not load, and the message about it leads to the accounts.
    private func openList() {
        let button = app.alerts.buttons["Accounts"]
        XCTAssertTrue(button.waitForExistence(timeout: patience))
        button.tap()
        XCTAssertTrue(app.navigationBars["Accounts"].waitForExistence(timeout: patience))
    }

    /// Reading the row at once is too early while the list is still sliding in.
    private func expectChosen(_ label: String) {
        let row = app.buttons[label]
        XCTAssertTrue(row.waitForExistence(timeout: patience))
        let chosen = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isSelected == true"), object: row)
        XCTAssertEqual(XCTWaiter().wait(for: [chosen], timeout: patience), .completed)
    }

    private func expectPrivacyPolicy() {
        XCTAssertTrue(app.descendants(matching: .any)["Privacy policy"].firstMatch.waitForExistence(timeout: patience))
    }

    private func edit(_ label: String) {
        let button = app.buttons["Edit \(label)"]
        XCTAssertTrue(button.waitForExistence(timeout: patience))
        button.tap()
        XCTAssertTrue(app.navigationBars["Edit account"].waitForExistence(timeout: patience))
    }

    private func delete(_ label: String) {
        edit(label)
        app.buttons["Delete account"].tap()
        let sure = app.buttons["Delete"]
        XCTAssertTrue(sure.waitForExistence(timeout: patience))
        sure.tap()
    }

    private func keepPicture(_ name: String) {
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
}
