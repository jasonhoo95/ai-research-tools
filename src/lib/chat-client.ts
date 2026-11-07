import { ApiError, appApi, refreshSession } from "@/lib/api"
import type {
  ArtifactKind,
  ChatHistoryItem,
  ChatRequestBody,
  ChatResponse,
  FileChatResponse,
  GeneratedArtifact,
} from "@/lib/chat-types"

/** One line of the streamed chat response. */
type ChatStreamEvent =
  | { type: "delta"; text: string }
  | ({ type: "done" } & ChatResponse)
  | { type: "error"; message: string }

function postChatStream(body: ChatRequestBody, signal?: AbortSignal) {
  return fetch("/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify(body),
    signal,
  })
}

export const chatClient = {
  async ask(body: ChatRequestBody): Promise<ChatResponse> {
    // Links in the message (a long YouTube video) can take minutes to read.
    const { data } = await appApi.post<ChatResponse>("/chat", body, { timeout: 300_000 })
    return data
  },

  /**
   * Like `ask`, but the reply streams in: `onText` gets the reply so far each
   * time more arrives. Resolves with the finished reply, whose text can differ
   * from the streamed one (inline links become [1], [2] citations).
   */
  async askStream(
    body: ChatRequestBody,
    onText: (textSoFar: string) => void,
    signal?: AbortSignal,
  ): Promise<ChatResponse> {
    let response = await postChatStream(body, signal)
    // Expired access token: refresh once and retry, like `appApi` does.
    if (response.status === 401 && (await refreshSession())) {
      response = await postChatStream(body, signal)
    }
    if (!response.ok || !response.body) {
      const payload = await response.json().catch(() => ({ message: "Request failed" }))
      throw new ApiError(
        payload.message || `Request failed with status ${response.status}`,
        response.status,
        payload,
      )
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    let text = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline: number
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (!line) continue
        const event = JSON.parse(line) as ChatStreamEvent
        if (event.type === "delta") {
          text += event.text
          onText(text)
        } else if (event.type === "error") {
          throw new ApiError(event.message, 502, { message: event.message })
        } else {
          return event
        }
      }
    }
    throw new ApiError("The answer stopped before it finished. Please try again.", 0, {
      message: "Stream ended early",
    })
  },

  /** Generate one artifact of the given kind from a title and prompt. */
  async generateArtifact(body: {
    kind: ArtifactKind
    title?: string
    prompt: string
    history?: ChatHistoryItem[]
    /** Build it from this chat's uploaded documents where relevant. */
    chatId?: string
    fileIds?: string[]
  }): Promise<GeneratedArtifact> {
    const { data } = await appApi.post<GeneratedArtifact>("/chat/artifact", body)
    return data
  },

  /** Ask about one or more files, e.g. to compare or extract from them. */
  async askWithFiles(args: {
    files: File[]
    message: string
    system?: string
    history?: ChatHistoryItem[]
    /** Index the files into this chat so follow-ups can search them. */
    chatId?: string
    /** The user message the files were sent with. */
    messageId?: string
  }): Promise<FileChatResponse> {
    const form = new FormData()
    for (const file of args.files) form.append("files", file)
    form.append("message", args.message)
    if (args.system) form.append("system", args.system)
    if (args.history) form.append("history", JSON.stringify(args.history))
    if (args.chatId) form.append("chatId", args.chatId)
    if (args.messageId) form.append("messageId", args.messageId)

    const { data } = await appApi.post<FileChatResponse>("/chat/file", form)
    return data
  },
}
