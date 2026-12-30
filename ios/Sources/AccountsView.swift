import SwiftUI

/// The list of accounts. A tap opens one, also the current one, if its sign-in page is stuck.
struct AccountsView: View {
    let accounts: AccountStore
    let open: (Account) -> Void
    let forget: (Account) async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var isAdding = false

    var body: some View {
        NavigationStack {
            if accounts.all.isEmpty {
                AccountForm(accounts: accounts, account: nil, open: open, forget: forget)
            } else {
                list
            }
        }
        // Without an account there is nothing behind the sheet.
        .interactiveDismissDisabled(accounts.all.isEmpty)
    }

    private var list: some View {
        List {
            ForEach(accounts.all) { account in
                HStack {
                    Button { open(account) } label: { row(account) }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(account.id == accounts.current?.id ? .isSelected : [])
                    NavigationLink("Edit") {
                        AccountForm(accounts: accounts, account: account, open: open, forget: forget)
                    }
                    .accessibilityLabel("Edit \(account.label)")
                    .fixedSize()
                }
            }
            PrivacySection()
        }
        .navigationTitle("Accounts")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(isPresented: $isAdding) {
            AccountForm(accounts: accounts, account: nil, open: open, forget: forget)
        }
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
            ToolbarItem(placement: .primaryAction) {
                Button("Add account", systemImage: "plus") { isAdding = true }
            }
        }
    }

    private func row(_ account: Account) -> some View {
        HStack {
            Image(systemName: account.id == accounts.current?.id ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(.tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading) {
                Text(account.label)
                if !account.name.isEmpty { Text(account.host).font(.footnote).foregroundStyle(.secondary) }
            }
            Spacer()
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// Apple wants the policy to be easy to find inside the app as well. It opens in the browser.
private struct PrivacySection: View {
    var body: some View {
        Section {
            Link("Privacy policy", destination: URL(string: "https://github.com/sapn95/bb-pr-pocket/blob/main/PRIVACY.md")!)
        }
    }
}

/// The form for a new account, or for the given one.
private struct AccountForm: View {
    let accounts: AccountStore
    let account: Account?
    let open: (Account) -> Void
    let forget: (Account) async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var address: String
    @State private var name: String
    @State private var isInvalid = false
    @State private var isDeleting = false
    /// While a session is being removed, nothing else may open an account.
    @State private var isBusy = false

    init(
        accounts: AccountStore,
        account: Account?,
        open: @escaping (Account) -> Void,
        forget: @escaping (Account) async -> Void
    ) {
        self.accounts = accounts
        self.account = account
        self.open = open
        self.forget = forget
        _address = State(initialValue: account?.server ?? "")
        _name = State(initialValue: account?.name ?? "")
    }

    var body: some View {
        Form {
            Section {
                TextField("https://bitbucket.example.com", text: $address)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityLabel("Bitbucket server")
            } header: {
                Text("Bitbucket server")
            } footer: {
                if isInvalid { Text("Enter an https address.").foregroundStyle(.red) }
            }
            Section("Name (optional)") {
                TextField("Work, or your mail address", text: $name)
                    .accessibilityLabel("Name")
            }
            if let account {
                Section {
                    Button("Sign out") {
                        isBusy = true
                        Task {
                            await forget(account)
                            reopen(account)
                        }
                    }
                    Button("Delete account", role: .destructive) { isDeleting = true }
                        .confirmationDialog("Delete \(account.label)?", isPresented: $isDeleting, titleVisibility: .visible) {
                            Button("Delete", role: .destructive) { delete(account) }
                        } message: {
                            Text("This signs you out on this phone. Nothing changes on the server.")
                        }
                }
            }
            PrivacySection()
        }
        .disabled(isBusy)
        .navigationBarBackButtonHidden(isBusy)
        .interactiveDismissDisabled(isBusy)
        .navigationTitle(account == nil ? "Add account" : "Edit account")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(isBusy) } }
    }

    private func save() {
        guard let server = Server(address) else {
            isInvalid = true
            return
        }
        var changed = account ?? Account(server: server.base)
        changed.name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        changed.server = server.base
        guard let account else {
            accounts.save(changed)
            return open(changed)
        }
        if account.server == changed.server {
            accounts.save(changed)
            return dismiss()
        }
        // The session belongs to the old server.
        isBusy = true
        Task {
            await forget(account)
            accounts.save(changed)
            reopen(changed)
        }
    }

    /// After its session ended. The account on screen stays the same one.
    private func reopen(_ account: Account) {
        if account.id == accounts.current?.id { open(account) } else { dismiss() }
    }

    private func delete(_ account: Account) {
        let wasOnScreen = account.id == accounts.current?.id
        isBusy = true
        Task {
            await forget(account)
            accounts.delete(account)
            if wasOnScreen, let next = accounts.current { open(next) } else { dismiss() }
        }
    }
}
