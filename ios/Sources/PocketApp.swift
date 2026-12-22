import SwiftUI

@main
struct PocketApp: App {
    var body: some Scene {
        WindowGroup { Browser().background(Color(.systemBackground)) }
    }
}

struct Browser: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> BrowserController { BrowserController() }
    func updateUIViewController(_ controller: BrowserController, context: Context) {}
}
