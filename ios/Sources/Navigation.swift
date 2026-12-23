import Foundation

/// Only https, plus the frames and empty windows that sign-in pages build themselves.
func mayLoad(_ url: URL?, inFrame: Bool, inPopup: Bool) -> Bool {
    let scheme = url?.scheme?.lowercased() ?? ""
    return inFrame || scheme == "https" || (inPopup && ["", "about"].contains(scheme))
}

/// An address short enough for an alert, and without the query, which may hold sign-in tokens.
func shortAddress(_ url: URL?) -> String {
    guard let url, let scheme = url.scheme else { return "an empty address" }
    guard let host = url.host(), !host.isEmpty else { return "\(scheme):" }
    return "\(scheme)://\(host)\(url.port.map { ":\($0)" } ?? "")"
}

/// A page that dies again right after it was reopened would otherwise be reopened for ever.
struct Crashes {
    private var last: Date?

    mutating func mayReopen(at now: Date = Date()) -> Bool {
        defer { last = now }
        return last.map { now.timeIntervalSince($0) > 30 } ?? true
    }
}
