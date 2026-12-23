import Foundation
import Observation
import WebKit

/// A server and a sign-in of its own. The name is only for the person using the phone.
struct Account: Codable, Identifiable, Equatable {
    /// The account from before there were several. It keeps the session it already has.
    static let first = UUID(uuidString: "00000000-0000-0000-0000-000000000001")!

    var id = UUID()
    var name = ""
    var server: String

    var host: String { String(server.dropFirst("https://".count)) }
    var label: String { name.isEmpty ? host : name }
}

/// All accounts, in the order they were added, and the one on screen.
@MainActor @Observable
final class AccountStore {
    private(set) var all: [Account] = []
    private var chosen: UUID?
    @ObservationIgnored private let settings: UserDefaults

    var current: Account? { all.first { $0.id == chosen } ?? all.first }

    init(settings: UserDefaults = .standard) {
        self.settings = settings
        if let text = settings.string(forKey: "accounts"),
           let saved = try? JSONDecoder().decode([Account].self, from: Data(text.utf8)) {
            all = saved.filter { Server($0.server) != nil }
        }
        chosen = settings.string(forKey: "current").flatMap(UUID.init)
        if all.isEmpty, let old = settings.string(forKey: "server").flatMap(Server.init) {
            all = [Account(id: Account.first, server: old.base)]
        }
    }

    /// Adds the account, or replaces the one with the same id.
    func save(_ account: Account) {
        if let index = all.firstIndex(where: { $0.id == account.id }) {
            all[index] = account
        } else {
            all.append(account)
        }
        write()
    }

    func delete(_ account: Account) {
        all.removeAll { $0.id == account.id }
        write()
    }

    func choose(_ account: Account) {
        chosen = account.id
        write()
    }

    private func write() {
        guard let data = try? JSONEncoder().encode(all) else { return }
        settings.set(String(decoding: data, as: UTF8.self), forKey: "accounts")
        settings.set(current?.id.uuidString, forKey: "current")
        settings.removeObject(forKey: "server")
    }

    /// What is left of deleted accounts. WebKit only removes a store that nothing uses any more.
    func removeLeftovers() {
        // Starts WebKit. Asking for the identifiers before that crashes the app.
        _ = WKWebsiteDataStore.default()
        Task {
            for id in await WKWebsiteDataStore.allDataStoreIdentifiers where !all.contains(where: { $0.id == id }) {
                try? await WKWebsiteDataStore.remove(forIdentifier: id)
            }
        }
    }
}
