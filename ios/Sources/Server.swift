import Foundation

/// The address of a Bitbucket server: `https://host[:port][/context]`.
struct Server: Equatable {
    let base: String
    let origin: String

    var dashboard: URL { URL(string: base + "/dashboard")! }

    /// Accepts what someone types or pastes, or returns nil.
    init?(_ typed: String) {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: text.contains("://") ? text : "https://" + text),
              parts.scheme?.lowercased() == "https",
              let host = parts.encodedHost?.lowercased(), !host.isEmpty, !host.contains(where: { " %".contains($0) }),
              parts.user == nil, (1...65535).contains(parts.port ?? 443)
        else { return nil }
        let port = parts.port.flatMap { $0 == 443 ? nil : ":\($0)" } ?? ""
        var context = parts.percentEncodedPath
        while context.hasSuffix("/") { context.removeLast() }
        if context.hasSuffix("/dashboard") { context.removeLast("/dashboard".count) }
        while context.hasSuffix("/") { context.removeLast() }
        origin = "https://\(host)\(port)"
        base = origin + context
        guard URL(string: base + "/dashboard") != nil else { return nil }
    }
}
