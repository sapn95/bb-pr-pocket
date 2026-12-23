import XCTest
@testable import BBPRPocket

@MainActor
final class AccountsTests: XCTestCase {
    private let suite = "AccountsTests"
    private var settings: UserDefaults { UserDefaults(suiteName: suite)! }

    override func setUp() async throws { settings.removePersistentDomain(forName: suite) }

    func testAddsChangesAndRemoves() {
        let store = AccountStore(settings: settings)
        XCTAssertNil(store.current)
        let work = Account(name: "Work", server: "https://git.example.com")
        let other = Account(server: "https://git.example.org/bitbucket")
        store.save(work)
        store.save(other)
        store.choose(other)
        XCTAssertEqual(other.label, "git.example.org/bitbucket")

        var renamed = work
        renamed.name = "Job"
        store.save(renamed)
        let again = AccountStore(settings: settings)
        XCTAssertEqual(again.all, [renamed, other])
        XCTAssertEqual(again.current, other)

        // Without the one on screen, the first of the others takes over.
        again.delete(other)
        XCTAssertEqual(again.current, renamed)
        again.delete(renamed)
        XCTAssertNil(AccountStore(settings: settings).current)
    }

    func testKeepsTheServerFromBeforeThereWereAccounts() {
        settings.set("https://git.example.com", forKey: "server")
        let store = AccountStore(settings: settings)
        XCTAssertEqual(store.all, [Account(id: Account.first, server: "https://git.example.com")])
        store.save(store.all[0])
        XCTAssertNil(settings.string(forKey: "server"))
    }
}
