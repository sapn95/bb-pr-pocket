import Foundation

/// The address of a Bitbucket server: `https://host[:port][/context]`.
struct Server: Equatable {
    /// Where Bitbucket's own pages start. Whatever comes before is its context path.
    private static let pages: Set = [
        "projects", "users", "repos", "dashboard", "login", "plugins", "admin", "account", "profile", "rest",
    ]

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
        let path = parts.percentEncodedPath.split(separator: "/")
        // Some servers live under /scm themselves. Only the address for git clone has it as a route.
        let isClone = path.last?.hasSuffix(".git") == true
        let context = path
            .prefix { !Self.pages.contains($0.lowercased()) && !(isClone && $0 == "scm") }
            .map { "/" + $0 }
            .joined()
        origin = "https://\(host)\(port)"
        base = origin + context
        guard URL(string: base + "/dashboard") != nil else { return nil }
    }

    /// Whether a page with this security origin is one of this server. WebKit says 0 for the default port.
    func owns(scheme: String, host: String, port: Int) -> Bool {
        guard let own = URLComponents(string: origin), let ownHost = own.encodedHost else { return false }
        let brackets = CharacterSet(charactersIn: "[]")
        return scheme.lowercased() == "https"
            && host.lowercased().trimmingCharacters(in: brackets) == ownHost.trimmingCharacters(in: brackets)
            && (port == 0 ? 443 : port) == own.port ?? 443
    }

    /// The one page that the app takes over.
    func isOwnPage(_ url: URL?) -> Bool {
        guard let url,
              let page = URLComponents(url: url, resolvingAgainstBaseURL: true),
              let own = URLComponents(url: dashboard, resolvingAgainstBaseURL: true),
              owns(scheme: page.scheme ?? "", host: page.encodedHost ?? "", port: page.port ?? 0)
        else { return false }
        return [own.percentEncodedPath, own.percentEncodedPath + "/"].contains(page.percentEncodedPath)
    }
}
