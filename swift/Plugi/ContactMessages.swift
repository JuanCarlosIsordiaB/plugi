import SwiftUI

private let conversationPath = "/vehicle-contact/conversations"

private func pageQuery(before cursor: UUID?) -> [URLQueryItem] {
    cursor.map { [URLQueryItem(name: "before", value: $0.uuidString)] } ?? []
}

struct InboxView: View {
    @ObservedObject var session: AuthSession
    @State private var items: [ContactConversation]?
    @State private var cursor: UUID?
    @State private var loading = false
    @State private var failure: RequestMessage?
    @State private var failedCursor: UUID?
    @State private var composing = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                Button { composing = true } label: {
                    Label("New message", systemImage: "square.and.pencil")
                }
                .buttonStyle(AccountPrimaryButtonStyle())
                .accessibilityHint("Find a driver by plate or VIN.")

                if let items {
                    if items.isEmpty, !loading, failure == nil {
                        emptyInbox
                    } else if !items.isEmpty {
                        Text("Conversations")
                            .font(.headline)
                            .accessibilityAddTraits(.isHeader)
                            .padding(.top, 6)

                        ForEach(items) { item in
                            NavigationLink {
                                ContactThreadView(session: session, id: item.id)
                            } label: {
                                ConversationRow(item: item)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                if loading {
                    ProgressView("Loading conversations…")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                } else if let failure {
                    CommunityPanel {
                        ContactFeedback(text: failure, isError: true)
                        Button("Retry") { Task { await load(before: failedCursor) } }
                            .frame(minHeight: 44)
                    }
                } else if let cursor {
                    Button("Load older conversations") { Task { await load(before: cursor) } }
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
            }
            .frame(maxWidth: 500)
            .padding(.horizontal, 20)
            .padding(.top, 16)
            .padding(.bottom, 24)
            .frame(maxWidth: .infinity)
        }
        .plugiFormStyle()
        .navigationTitle("Messages")
        .toolbar {
            Button("Refresh messages", systemImage: "arrow.clockwise") { Task { await load() } }
                .disabled(loading)
        }
        .task { await load() }
        .refreshable { await load() }
        .navigationDestination(isPresented: $composing) {
            DriverContactView(session: session, onViewMessages: { composing = false })
        }
    }

    private var emptyInbox: some View {
        CommunityPanel {
            Image(systemName: "bubble.left.and.bubble.right")
                .font(.title2.weight(.semibold))
                .foregroundStyle(MapPalette.green)
                .frame(width: 48, height: 48)
                .background(MapPalette.available, in: RoundedRectangle(cornerRadius: 14))
                .accessibilityHidden(true)

            Text("No conversations yet")
                .font(.headline)
                .accessibilityAddTraits(.isHeader)

            Text("Incoming messages appear here. When you contact a driver, the conversation appears after they reply.")
                .font(.subheadline)
                .foregroundStyle(MapPalette.muted)
        }
    }

    private func load(before: UUID? = nil) async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        failure = nil
        do {
            let page: ContactInbox = try await session.authorized("GET", conversationPath, query: pageQuery(before: before))
            try Task.checkCancellation()
            if before == nil {
                items = page.conversations
            } else {
                let existing = Set((items ?? []).map(\.id))
                items?.append(contentsOf: page.conversations.filter { !existing.contains($0.id) })
            }
            cursor = page.conversations.count == 50 ? page.conversations.last?.id : nil
        } catch {
            if !Task.isCancelled {
                failure = authMessage(error)
                failedCursor = before
            }
        }
    }
}

private struct ConversationRow: View {
    let item: ContactConversation
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 18)
        HStack(spacing: 12) {
            Image(systemName: "bubble.left.fill")
                .font(.body)
                .foregroundStyle(MapPalette.green)
                .frame(width: 42, height: 42)
                .background(MapPalette.available, in: RoundedRectangle(cornerRadius: 12))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 5) {
                let layout = dynamicTypeSize.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))
                layout {
                    Text(senderLabel)
                        .font(.headline)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(inboxTimestamp)
                        .font(.caption)
                        .foregroundStyle(MapPalette.muted)
                        .accessibilityLabel(Text(verbatim: contactTimestamp(item.updatedAt, locale: locale)))
                }

                if let preview = item.latestMessage {
                    Text(preview.body)
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                        .lineLimit(dynamicTypeSize.isAccessibilitySize ? 4 : 2)
                        .privacySensitive()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Image(systemName: "chevron.forward")
                .font(.caption.weight(.semibold))
                .foregroundStyle(MapPalette.green)
                .accessibilityHidden(true)
        }
        .multilineTextAlignment(.leading)
        .padding(14)
        .background(MapPalette.surface, in: shape)
        .overlay { shape.strokeBorder(MapPalette.line).allowsHitTesting(false) }
        .contentShape(shape)
        .accessibilityElement(children: .combine)
    }

    @Environment(\.locale) private var locale

    private var senderLabel: LocalizedStringKey {
        guard let preview = item.latestMessage else { return "Charging conversation" }
        return preview.mine ? "You" : "Other driver"
    }

    private var inboxTimestamp: LocalizedStringKey {
        guard let date = contactDate(item.updatedAt) else { return "\(item.updatedAt)" }
        let calendar = Calendar.current
        if calendar.isDateInToday(date) {
            return "\(date.formatted(.dateTime.hour().minute().locale(locale)))"
        }
        if calendar.isDateInYesterday(date) { return "Yesterday" }
        return "\(date.formatted(.dateTime.year().month(.abbreviated).day().locale(locale)))"
    }
}

private struct ContactThreadView: View {
    @ObservedObject var session: AuthSession
    let id: UUID
    @State private var messages: [ContactMessage]?
    @State private var cursor: UUID?
    @State private var failedCursor: UUID?
    @State private var loading = false
    @State private var mutating = false
    @State private var loadError: RequestMessage?
    @State private var actionError: RequestMessage?
    @State private var draft = ""
    @State private var confirmBlock = false
    @State private var mutation: Task<Void, Never>?
    @FocusState private var editing: Bool

    private var path: String { "\(conversationPath)/\(id.uuidString)" }
    private var blocked: Bool { session.blockedConversationIDs.contains(id) }
    private var replyText: String {
        draft.split(whereSeparator: \.isNewline).joined(separator: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
    private var canSend: Bool { !mutating && !loading && ContactMessageField.valid(replyText) }

    var body: some View {
        ScrollViewReader { proxy in
            List {
                Group {
                    if let loadError {
                        ContactFeedback(text: loadError, isError: true)
                        Button("Retry") { Task { await load(before: failedCursor) } }
                            .disabled(loading || mutating)
                    } else if let cursor {
                        Button("Load older messages") { Task { await load(before: cursor) } }
                            .disabled(loading || mutating)
                    }
                    if loading { ProgressView("Loading messages…") }
                }
                .plugiRowStyle()
                if let messages {
                    if messages.isEmpty {
                        Text("There are no visible messages in this conversation.")
                            .foregroundStyle(MapPalette.muted)
                            .plugiRowStyle()
                    }
                    ForEach(messages) { message in
                        ContactBubble(session: session, message: message)
                            .id(message.id)
                            .listRowSeparator(.hidden)
                            .listRowBackground(Color.clear)
                    }
                }
            }
            .listStyle(.plain)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: messages?.last?.id) { _, latest in
                if let latest { proxy.scrollTo(latest, anchor: .bottom) }
            }
            .refreshable { await load() }
        }
        .plugiFormStyle()
        .safeAreaInset(edge: .bottom, spacing: 0) { composer }
        .navigationTitle("Conversation")
        .toolbar {
            Button("Refresh conversation", systemImage: "arrow.clockwise") { Task { await load() } }
                .disabled(loading || mutating)
            if messages != nil && !blocked {
                Menu {
                    Button("Block driver", systemImage: "hand.raised", role: .destructive) { confirmBlock = true }
                } label: {
                    Label("Conversation actions", systemImage: "ellipsis.circle")
                }
                .disabled(mutating || loading)
            }
        }
        .alert("Block this driver?", isPresented: $confirmBlock) {
            Button("Block driver", role: .destructive) { mutation = Task { await block() } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("This stops both of you from sending each other charging messages.") }
        .task { await load() }
        .onDisappear { mutation?.cancel() }
    }

    @ViewBuilder
    private var composer: some View {
        if messages != nil {
            VStack(alignment: .leading, spacing: 8) {
                if let actionError { ContactFeedback(text: actionError, isError: true) }
                if blocked {
                    Label("You blocked this driver.", systemImage: "hand.raised")
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                } else {
                    HStack(alignment: .bottom, spacing: 8) {
                        TextField("Write a reply", text: $draft, axis: .vertical)
                            .focused($editing)
                            .accessibilityLabel("Reply")
                            .privacySensitive()
                            .lineLimit(1...4)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .frame(minHeight: 44)
                            .background(MapPalette.paper, in: RoundedRectangle(cornerRadius: 14))
                            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(MapPalette.line).allowsHitTesting(false))
                            .disabled(mutating)

                        Button { mutation = Task { await reply() } } label: {
                            Label("Send reply", systemImage: "arrow.up")
                                .labelStyle(.iconOnly)
                                .font(.body.weight(.semibold))
                                .frame(width: 44, height: 44)
                                .foregroundStyle(canSend ? MapPalette.surface : MapPalette.muted)
                                .background(canSend ? MapPalette.green : MapPalette.wash, in: RoundedRectangle(cornerRadius: 14))
                        }
                        .buttonStyle(.plain)
                        .disabled(!canSend)
                    }
                    Text(draft.isEmpty ? "Plain text, without links." : "\(replyText.utf16.count)/500 · Plain text, without links.")
                        .font(.caption)
                        .foregroundStyle(replyText.utf16.count > 500 ? Color.red : MapPalette.muted)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal)
            .padding(.vertical, 8)
            .background(MapPalette.surface)
            .overlay(alignment: .top) { Divider().accessibilityHidden(true) }
        }
    }

    private func load(before: UUID? = nil) async {
        guard !loading, !mutating else { return }
        loading = true
        defer { loading = false }
        loadError = nil
        do {
            let page: ContactThread = try await session.authorized("GET", path, query: pageQuery(before: before))
            try Task.checkCancellation()
            guard page.id == id else { throw APIError.invalidResponse }
            if before == nil {
                messages = page.messages
            } else {
                let existing = Set((messages ?? []).map(\.id))
                messages?.insert(contentsOf: page.messages.filter { !existing.contains($0.id) }, at: 0)
            }
            cursor = page.messages.count == 100 ? page.messages.first?.id : nil
        } catch {
            if !Task.isCancelled {
                loadError = authMessage(error)
                failedCursor = before
            }
        }
    }

    private func reply() async {
        guard canSend, !blocked else { return }
        let message = replyText
        mutating = true
        defer { mutating = false }
        actionError = nil
        do {
            let sent: ContactMessage = try await session.authorized("POST", "\(path)/replies",
                body: ["message": message])
            draft = ""
            editing = false
            messages?.append(sent)
        } catch {
            actionError = authMessage(error)
        }
    }

    private func block() async {
        guard !mutating, !loading, !blocked else { return }
        mutating = true
        defer { mutating = false }
        actionError = nil
        do {
            let _: APIEmpty = try await session.authorized("POST", "\(path)/block")
            session.blockedConversationIDs.insert(id)
            draft = ""
            editing = false
        } catch {
            actionError = authMessage(error)
        }
    }
}

private struct ContactBubble: View {
    @ObservedObject var session: AuthSession
    let message: ContactMessage
    @State private var reporting = false
    @State private var confirming = false
    @State private var reported = false
    @Environment(\.locale) private var locale
    @State private var errorText: RequestMessage?

    var body: some View {
        HStack {
            if message.mine { Spacer(minLength: 30) }
            VStack(alignment: .leading, spacing: 5) {
                Text(message.mine ? "You" : "Other driver")
                    .font(.caption.bold())
                    .foregroundStyle(MapPalette.green)
                Text(message.body)
                    .font(.body)
                    .fixedSize(horizontal: false, vertical: true)
                    .privacySensitive()
                Text(contactTimestamp(message.createdAt, locale: locale)).font(.caption).foregroundStyle(MapPalette.muted)
                if !message.mine {
                    if reported {
                        Text("Message reported.").font(.caption)
                    } else {
                        Button(reporting ? "Reporting…" : "Report message") { confirming = true }
                            .font(.footnote)
                            .frame(minHeight: 44, alignment: .leading)
                            .buttonStyle(.borderless)
                            .disabled(reporting)
                            .confirmationDialog("Report this message", isPresented: $confirming, titleVisibility: .visible) {
                                ForEach(reportReasons, id: \.code) { reason in
                                    Button(reason.title) { Task { await report(reason: reason.code) } }
                                }
                                Button("Cancel", role: .cancel) {}
                            } message: { Text("Select a reason to submit your report for review.") }
                    }
                    if let errorText { ContactFeedback(text: errorText, isError: true) }
                }
            }
            .padding(12)
            .background(message.mine ? MapPalette.available : MapPalette.surface, in: RoundedRectangle(cornerRadius: 16))
            .overlay {
                RoundedRectangle(cornerRadius: 16)
                    .strokeBorder(MapPalette.line)
                    .allowsHitTesting(false)
            }
            if !message.mine { Spacer(minLength: 30) }
        }
    }

    private let reportReasons: [(code: String, title: LocalizedStringKey)] = [
        ("abuse", "Abuse"), ("spam", "Spam"), ("other", "Other")
    ]

    private func report(reason: String) async {
        guard !reporting, !reported, !message.mine else { return }
        reporting = true
        defer { reporting = false }
        errorText = nil
        do {
            let _: APIEmpty = try await session.authorized("POST", "/vehicle-contact/messages/\(message.id.uuidString)/report",
                body: ["reason": reason])
            reported = true
        } catch {
            errorText = authMessage(error)
        }
    }
}
