import XCTest

/// Goes through the accounts by hand. The addresses do not exist, so the page never loads.
/// Needs a simulator without accounts, so delete the app there first.
@MainActor
final class AccountsUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() async throws { continueAfterFailure = false }

    func testAddsSwitchesRenamesAndDeletes() {
        app.launch()

        fill(server: "http://a.invalid", name: "First")
        XCTAssertTrue(app.staticTexts["Enter an https address."].waitForExistence(timeout: 5))
        let server = app.textFields["Bitbucket server"]
        server.tap()
        server.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40) + "a.invalid")
        app.buttons["Save"].tap()

        openList()
        app.buttons["Add account"].tap()
        fill(server: "b.invalid", name: "")
        openList()
        XCTAssertTrue(app.buttons["b.invalid"].isSelected)
        XCTAssertFalse(app.buttons["First, a.invalid"].isSelected)
        keepPicture("list")

        app.buttons["First, a.invalid"].tap()
        openList()
        XCTAssertTrue(app.buttons["First, a.invalid"].isSelected)

        app.buttons["Edit b.invalid"].tap()
        let name = app.textFields["Name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        keepPicture("form")
        name.tap()
        name.typeText("Second")
        app.buttons["Save"].tap()

        // Ending the session of the other account leaves the one on screen where it is.
        edit("Second")
        app.buttons["Sign out"].tap()
        XCTAssertTrue(app.navigationBars["Accounts"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["First, a.invalid"].isSelected)
        // So does moving it to another server, which ends its session as well.
        edit("Second")
        let moved = app.textFields["Bitbucket server"]
        XCTAssertTrue(moved.waitForExistence(timeout: 5))
        moved.tap()
        moved.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 40) + "c.invalid")
        app.buttons["Save"].tap()
        XCTAssertTrue(app.navigationBars["Accounts"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["First, a.invalid"].isSelected)
        XCTAssertFalse(app.buttons["Second, c.invalid"].isSelected)

        delete("Second")
        XCTAssertTrue(app.buttons["Edit First"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Edit Second"].exists)
        delete("First")
        // Without an account the app asks for one.
        XCTAssertTrue(app.navigationBars["Add account"].waitForExistence(timeout: 5))
    }

    private func fill(server: String, name: String) {
        let field = app.textFields["Bitbucket server"]
        XCTAssertTrue(field.waitForExistence(timeout: 20))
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
        XCTAssertTrue(button.waitForExistence(timeout: 60))
        button.tap()
        XCTAssertTrue(app.navigationBars["Accounts"].waitForExistence(timeout: 5))
    }

    private func edit(_ label: String) {
        let button = app.buttons["Edit \(label)"]
        XCTAssertTrue(button.waitForExistence(timeout: 5))
        button.tap()
    }

    private func delete(_ label: String) {
        edit(label)
        app.buttons["Delete account"].tap()
        let sure = app.buttons["Delete"]
        XCTAssertTrue(sure.waitForExistence(timeout: 5))
        sure.tap()
    }

    private func keepPicture(_ name: String) {
        let picture = XCTAttachment(screenshot: app.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
}
