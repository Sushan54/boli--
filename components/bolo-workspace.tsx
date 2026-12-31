'use client'

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import {
  ArrowUp,
  AudioLines,
  Check,
  CircleHelp,
  Copy,
  FileText,
  Lightbulb,
  LoaderCircle,
  Mic,
  Menu,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  PenLine,
  Play,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  Upload,
  Volume2,
  X,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth-client'
import { AVAILABLE_MODELS } from '@/lib/ai-models'
import { splitSpeechText } from '@/lib/voice-utils'
import type { SpeechVoice } from '@/lib/voice-provider'
import { Button } from '@/components/ui/button'

type ConversationSummary = { id: string; title: string; updatedAt: Date }
type StoredMessage = { id: string; role: string; content: string }
type WorkspaceProps = {
  user: { name: string; email: string }
  initialConversations: ConversationSummary[]
  initialMessages: StoredMessage[]
  initialModel: string
  usage: { inputTokens: number; outputTokens: number }
}
type Attachment = { id: string; name: string; size: number; mimeType: string }

const starters = [
  { icon: Lightbulb, title: 'Think something through', prompt: 'Help me think through an idea I have: ' },
  { icon: PenLine, title: 'Write a first draft', prompt: 'Help me write a first draft of ' },
  { icon: FileText, title: 'Understand a topic', prompt: 'Explain the key things I should know about ' },
]

export function BoloWorkspace({
  user,
  initialConversations,
  initialMessages,
  initialModel,
  usage,
}: WorkspaceProps) {
  const router = useRouter()
  const [conversationList, setConversationList] = useState(initialConversations)
  const [activeId, setActiveId] = useState(() => initialConversations[0]?.id ?? crypto.randomUUID())
  const [activeMessages, setActiveMessages] = useState<StoredMessage[]>(initialMessages)
  const [model, setModel] = useState(initialModel)
  const [showSettings, setShowSettings] = useState(false)
  const [showMobileSidebar, setShowMobileSidebar] = useState(false)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
  const [search, setSearch] = useState('')
  const [savingModel, setSavingModel] = useState(false)
  const [settingsNotice, setSettingsNotice] = useState('')
  const [notice, setNotice] = useState('')
  const [busyOpening, setBusyOpening] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  function startNewConversation() {
    setActiveId(crypto.randomUUID())
    setActiveMessages([])
    setNotice('')
    setShowMobileSidebar(false)
    window.setTimeout(() => textareaRef.current?.focus(), 0)
  }

  async function openConversation(id: string) {
    setBusyOpening(true)
    setShowMobileSidebar(false)
    try {
      const response = await fetch(`/api/conversations/${encodeURIComponent(id)}`)
      if (!response.ok) throw new Error('Unable to load conversation')
      const data = await response.json() as { messages: StoredMessage[] }
      setActiveMessages(data.messages)
      setActiveId(id)
      setNotice('')
    } catch {
      setNotice('That conversation could not be opened. Please try again.')
    } finally {
      setBusyOpening(false)
    }
  }

  async function saveModelPreference(nextModel: string) {
    setModel(nextModel)
    setSavingModel(true)
    setSettingsNotice('')
    try {
      const response = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: nextModel }),
      })
      if (!response.ok) throw new Error('Could not save')
      setSettingsNotice('Preference saved')
    } catch {
      setSettingsNotice('Could not save your preference. Try again.')
    } finally {
      setSavingModel(false)
    }
  }

  async function signOut() {
    await authClient.signOut()
    router.replace('/sign-in')
    router.refresh()
  }

  function recordConversation(id: string, title: string) {
    setConversationList((current) => current.some((item) => item.id === id)
      ? current.map((item) => item.id === id ? { ...item, title, updatedAt: new Date() } : item)
      : [{ id, title, updatedAt: new Date() }, ...current])
  }

  const filteredConversations = conversationList.filter((item) =>
    item.title.toLowerCase().includes(search.trim().toLowerCase())
  )
  const activeUIMessages = activeMessages.map((message) => ({
    id: message.id,
    role: message.role as 'user' | 'assistant',
    parts: [{ type: 'text' as const, text: message.content }],
  }))

  return (
    <div className="bolo-shell">
      {showMobileSidebar && (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={() => setShowMobileSidebar(false)}
          type="button"
        />
      )}
      <aside className={`bolo-sidebar ${isSidebarCollapsed ? 'bolo-sidebar--collapsed' : ''} ${showMobileSidebar ? 'bolo-sidebar--mobile-open' : ''}`}>
        <div className="sidebar-topline">
          <a aria-label="BOLI AI home" className="brand" href="/">
            <span aria-hidden="true" className="brand-mark">b</span>
            <span className="brand-wordmark">BOLI <span>AI</span></span>
          </a>
          <Button
            aria-label={isSidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            className="sidebar-collapse"
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            size="icon"
            type="button"
            variant="ghost"
          >
            {isSidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </Button>
          <Button
            aria-label="Close navigation"
            className="sidebar-mobile-close"
            onClick={() => setShowMobileSidebar(false)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <X />
          </Button>
        </div>

        <Button className="new-conversation" onClick={startNewConversation} type="button">
          <MessageSquarePlus data-icon="inline-start" />
          <span>New chat</span>
          <span className="shortcut-hint">N</span>
        </Button>

        <label className="conversation-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search conversations</span>
          <input
            aria-label="Search conversations"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search"
            value={search}
          />
        </label>

        <div className="sidebar-section">
          <p className="sidebar-label">RECENT</p>
          {filteredConversations.length ? (
            <nav aria-label="Recent conversations" className="conversation-list">
              {filteredConversations.map((item) => (
                <button
                  aria-current={item.id === activeId ? 'page' : undefined}
                  className={`conversation-item ${item.id === activeId ? 'conversation-item--active' : ''}`}
                  key={item.id}
                  onClick={() => openConversation(item.id)}
                  type="button"
                >
                  {item.title}
                </button>
              ))}
            </nav>
          ) : (
            <div className="conversation-empty">
              <span className="conversation-empty-title">{search ? 'No matches' : 'No conversations yet'}</span>
              <span className="conversation-empty-copy">
                {search ? 'Try a different search.' : 'Your conversations will appear here.'}
              </span>
            </div>
          )}
        </div>

        <div className="sidebar-bottom">
          <Button className="help-link" onClick={() => setShowSettings(true)} type="button" variant="ghost">
            <CircleHelp data-icon="inline-start" />
            <span>Settings &amp; usage</span>
          </Button>
          <div className="account-summary">
            <span className="account-avatar">{user.name.trim().charAt(0).toUpperCase() || 'B'}</span>
            <span className="account-copy">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </span>
            <button aria-label="Sign out" className="sign-out-button" onClick={signOut} type="button">Sign out</button>
          </div>
        </div>
      </aside>

      <main className="bolo-main" id="home">
        <header className="workspace-header">
          <div className="header-context">
            <Button
              aria-label="Open navigation"
              className="mobile-menu-button"
              onClick={() => setShowMobileSidebar(true)}
              size="icon"
              type="button"
              variant="ghost"
            >
              <Menu />
            </Button>
            <span className="header-title">
              {conversationList.find((item) => item.id === activeId)?.title ?? 'New chat'}
            </span>
            <span aria-hidden="true" className="header-divider" />
            <span className="model-status">
              <span className="status-dot" />
              {AVAILABLE_MODELS.find((item) => item.id === model)?.label ?? 'BOLI AI'}
            </span>
          </div>
          <Button
            aria-label="Open settings"
            className="settings-button"
            onClick={() => setShowSettings(true)}
            type="button"
            variant="outline"
          >
            <Settings2 data-icon="inline-start" />
            <span>Settings</span>
          </Button>
        </header>

        <section aria-label="Conversation" className={`conversation-stage ${activeMessages.length ? 'conversation-stage--active' : ''}`}>
          {busyOpening && (
            <p className="loading-history"><LoaderCircle aria-hidden="true" /> Loading conversation…</p>
          )}
          <ChatThread
            key={activeId}
            id={activeId}
            initialMessages={activeUIMessages}
            onNotice={setNotice}
            onSaved={recordConversation}
            onRefresh={() => router.refresh()}
            notice={notice}
            textareaRef={textareaRef}
          />
          {notice && <p aria-live="polite" className="composer-notice composer-notice--visible">{notice}</p>}
        </section>
      </main>

      {showSettings && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => event.target === event.currentTarget && setShowSettings(false)}
        >
          <section aria-labelledby="setup-title" aria-modal="true" className="setup-dialog" role="dialog">
            <div className="dialog-heading">
              <span className="dialog-icon"><ShieldCheck aria-hidden="true" /></span>
              <Button aria-label="Close settings" className="dialog-close" onClick={() => setShowSettings(false)} size="icon" type="button" variant="ghost"><X /></Button>
            </div>
            <p className="eyebrow">Workspace</p>
            <h2 id="setup-title">Preferences &amp; usage</h2>
            <p className="dialog-description">Manage the model used for your private BOLI conversations.</p>
            <label className="model-setting">
              Response model
              <select
                aria-label="Response model"
                disabled={savingModel}
                onChange={(event) => saveModelPreference(event.target.value)}
                value={model}
              >
                {AVAILABLE_MODELS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
            <p aria-live="polite" className="settings-notice">
              {settingsNotice || (savingModel ? 'Saving preference…' : 'Model preference is saved to your account.')}
            </p>
            <div className="usage-summary">
              <span><strong>{(usage.inputTokens + usage.outputTokens).toLocaleString()}</strong><small>tokens used</small></span>
              <span><strong>{usage.inputTokens.toLocaleString()}</strong><small>input</small></span>
              <span><strong>{usage.outputTokens.toLocaleString()}</strong><small>output</small></span>
            </div>
            <Button className="dialog-done" onClick={() => setShowSettings(false)} type="button" variant="outline">Done</Button>
          </section>
        </div>
      )}
    </div>
  )
}

function ChatThread({
  id,
  initialMessages,
  notice,
  onNotice,
  onSaved,
  onRefresh,
  textareaRef,
}: {
  id: string
  initialMessages: Array<{ id: string; role: 'user' | 'assistant'; parts: Array<{ type: 'text'; text: string }> }>
  notice: string
  onNotice: (notice: string) => void
  onSaved: (id: string, title: string) => void
  onRefresh: () => void
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
}) {
  const [prompt, setPrompt] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [removingAttachmentId, setRemovingAttachmentId] = useState('')
  const [copiedId, setCopiedId] = useState('')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [voiceConfig, setVoiceConfig] = useState<{
    enabled: boolean
    provider: 'tarka' | 'gemini'
    voices: SpeechVoice[]
    voiceLabel: string
  }>({ enabled: false, provider: 'gemini', voices: [], voiceLabel: 'Voice is not configured' })
  const [selectedVoice, setSelectedVoice] = useState<SpeechVoice>('Kore')
  const [speechLoadingId, setSpeechLoadingId] = useState('')
  const [speakingId, setSpeakingId] = useState('')
  const [speechPaused, setSpeechPaused] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const messageEndRef = useRef<HTMLDivElement>(null)
  const speechAudioRef = useRef<HTMLAudioElement | null>(null)
  const speechCompletionRef = useRef<(() => void) | null>(null)
  const speechSessionRef = useRef(0)
  const voiceReplyPendingRef = useRef(false)
  const { messages, sendMessage, status, stop } = useChat({
    id,
    messages: initialMessages,
    transport: new DefaultChatTransport({ api: '/api/chat' }),
    onFinish: ({ messages: finishedMessages }) => {
      const firstPrompt = finishedMessages.find((message) => message.role === 'user')?.parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('') ?? 'New chat'
      onSaved(id, firstPrompt.slice(0, 72))
      onRefresh()
      if (voiceReplyPendingRef.current) {
        voiceReplyPendingRef.current = false
        const reply = [...finishedMessages].reverse().find((message) => message.role === 'assistant')
        const text = reply?.parts.filter((part) => part.type === 'text').map((part) => part.text).join('')
        if (reply && text) void playSpeech(reply.id, text)
      }
    },
    onError: (error) => {
      voiceReplyPendingRef.current = false
      onNotice(error.message || 'The response could not be completed. Please try again.')
    },
  })
  const isBusy = status === 'submitted' || status === 'streaming'

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, isBusy])

  useEffect(() => {
    let active = true
    void fetch('/api/voice/config')
      .then(async (response) => {
        if (!response.ok) throw new Error('Voice settings are unavailable.')
        return await response.json() as typeof voiceConfig
      })
      .then((config) => {
        if (active) setVoiceConfig(config)
      })
      .catch(() => {
        if (active) setVoiceConfig({ enabled: false, provider: 'gemini', voices: [], voiceLabel: 'Voice is unavailable' })
      })
    return () => { active = false }
  }, [])

  useEffect(() => () => {
    speechSessionRef.current += 1
    speechAudioRef.current?.pause()
    speechCompletionRef.current?.()
    if (speechAudioRef.current?.src.startsWith('blob:')) URL.revokeObjectURL(speechAudioRef.current.src)
  }, [])

  function chooseStarter(text: string) {
    setPrompt(text)
    onNotice('')
    textareaRef.current?.focus()
  }

  async function uploadFile(file: File) {
    setUploading(true)
    onNotice('')
    try {
      const formData = new FormData()
      formData.set('file', file)
      const response = await fetch('/api/upload', { method: 'POST', body: formData })
      const data = await response.json() as { fileId?: string; originalName?: string; size?: number; mimeType?: string; error?: string }
      if (!response.ok) throw new Error(data.error || 'The file could not be uploaded.')
      if (!data.fileId) throw new Error('The file upload did not return a file ID.')
      setAttachments((current) => [...current, {
        id: data.fileId!,
        name: data.originalName || file.name,
        size: data.size ?? file.size,
        mimeType: data.mimeType || file.type,
      }])
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'The file could not be uploaded.')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function removeUploadedFile(attachment: Attachment) {
    setRemovingAttachmentId(attachment.id)
    onNotice('')
    try {
      const response = await fetch(`/api/files/${encodeURIComponent(attachment.id)}`, { method: 'DELETE' })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'The uploaded file could not be deleted.')
      setAttachments((current) => current.filter((item) => item.id !== attachment.id))
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'The uploaded file could not be deleted.')
    } finally {
      setRemovingAttachmentId('')
    }
  }

  function sendPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = prompt.trim()
    if (!text || isBusy || uploading) return
    onNotice('')
    sendMessage({ text }, { body: { conversationId: id } })
    setPrompt('')
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  async function copyMessage(messageId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(messageId)
      window.setTimeout(() => setCopiedId(''), 1500)
    } catch {
      onNotice('This browser could not copy the response to your clipboard.')
    }
  }

  function stopSpeech() {
    speechSessionRef.current += 1
    speechAudioRef.current?.pause()
    if (speechAudioRef.current?.src.startsWith('blob:')) URL.revokeObjectURL(speechAudioRef.current.src)
    speechAudioRef.current = null
    speechCompletionRef.current?.()
    speechCompletionRef.current = null
    setSpeakingId('')
    setSpeechLoadingId('')
    setSpeechPaused(false)
  }

  async function playSpeech(messageId: string, markdown: string) {
    stopSpeech()
    const session = speechSessionRef.current
    const chunks = splitSpeechText(markdown)
    if (!chunks.length) {
      onNotice('This response has no text to read aloud.')
      return
    }

    setSpeechLoadingId(messageId)
    onNotice('')
    try {
      for (const text of chunks) {
        if (speechSessionRef.current !== session) return
        const response = await fetch('/api/voice/speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: selectedVoice }),
        })
        if (!response.ok) {
          const error = await response.json() as { error?: string }
          throw new Error(error.error || 'Speech playback could not be generated.')
        }
        const url = URL.createObjectURL(await response.blob())
        if (speechSessionRef.current !== session) {
          URL.revokeObjectURL(url)
          return
        }

        const audio = new Audio(url)
        speechAudioRef.current = audio
        setSpeechLoadingId('')
        setSpeakingId(messageId)
        await new Promise<void>((resolve, reject) => {
          let settled = false
          const finish = () => {
            if (settled) return
            settled = true
            audio.removeEventListener('ended', finish)
            audio.removeEventListener('error', fail)
            URL.revokeObjectURL(url)
            resolve()
          }
          const fail = () => {
            if (settled) return
            settled = true
            audio.removeEventListener('ended', finish)
            audio.removeEventListener('error', fail)
            URL.revokeObjectURL(url)
            reject(new Error('Audio playback failed. Check your device volume and try again.'))
          }
          speechCompletionRef.current = finish
          audio.addEventListener('ended', finish, { once: true })
          audio.addEventListener('error', fail, { once: true })
          void audio.play().catch(() => fail())
        })
        if (speechSessionRef.current !== session) return
      }
    } catch (error) {
      if (speechSessionRef.current === session) {
        onNotice(error instanceof Error ? error.message : 'Speech playback failed. Please try again.')
      }
    } finally {
      if (speechSessionRef.current === session) {
        speechAudioRef.current = null
        speechCompletionRef.current = null
        setSpeakingId('')
        setSpeechLoadingId('')
        setSpeechPaused(false)
      }
    }
  }

  function toggleSpeechPause() {
    const audio = speechAudioRef.current
    if (!audio) return
    if (audio.paused) {
      void audio.play().catch(() => onNotice('Audio could not resume. Please try again.'))
      setSpeechPaused(false)
    } else {
      audio.pause()
      setSpeechPaused(true)
    }
  }

  function sendVoiceTranscript(text: string) {
    const cleanText = text.trim()
    if (!cleanText || isBusy) return
    onNotice('')
    voiceReplyPendingRef.current = true
    sendMessage({ text: cleanText }, { body: { conversationId: id } })
    setPrompt('')
  }

  return (
    <>
      {messages.length === 0 ? (
        <div className="welcome-content">
          <p className="eyebrow">BOLI AI</p>
          <h1 id="welcome-title">What would you like to explore?</h1>
          <p className="welcome-description">
            Ask in English or Nepali, develop an idea, or turn a rough thought into a clear next step.
          </p>
          <div aria-label="Conversation starters" className="starter-list">
            {starters.map(({ icon: Icon, title, prompt: starterPrompt }) => (
              <button className="starter-item" key={title} onClick={() => chooseStarter(starterPrompt)} type="button">
                <span className="starter-icon"><Icon aria-hidden="true" /></span>
                <span className="starter-title">{title}</span>
                <ArrowUp aria-hidden="true" className="starter-arrow" />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div aria-live="polite" className="message-list">
          {messages.map((message) => {
            const text = message.parts
              .filter((part) => part.type === 'text')
              .map((part) => part.text)
              .join('')
            return (
              <article className={`message message--${message.role}`} key={message.id}>
                <div className="message-meta">
                  <div className="message-label">{message.role === 'user' ? 'You' : 'BOLI AI'}</div>
                  {message.role === 'assistant' && (
                    <div className="message-actions">
                      <button
                        aria-label={speakingId === message.id
                          ? speechPaused ? 'Resume response audio' : 'Pause response audio'
                          : 'Play response audio'}
                        className="copy-button message-action"
                        disabled={speechLoadingId !== '' && speechLoadingId !== message.id}
                        onClick={() => speakingId === message.id ? toggleSpeechPause() : void playSpeech(message.id, text)}
                        type="button"
                      >
                        {speechLoadingId === message.id
                          ? <LoaderCircle className="spin-icon" />
                          : speakingId === message.id
                            ? speechPaused ? <Play /> : <Pause />
                            : <Volume2 />}
                        <span>
                          {speechLoadingId === message.id
                            ? 'Preparing…'
                            : speakingId === message.id
                              ? speechPaused ? 'Resume' : 'Pause'
                              : 'Listen'}
                        </span>
                      </button>
                      {speakingId === message.id && (
                        <button aria-label="Stop response audio" className="copy-button message-action" onClick={stopSpeech} type="button">
                          <Square />
                          <span>Stop</span>
                        </button>
                      )}
                      <button
                        aria-label="Copy response"
                        className="copy-button message-action"
                        onClick={() => copyMessage(message.id, text)}
                        type="button"
                      >
                        {copiedId === message.id ? <Check /> : <Copy />}
                        <span>{copiedId === message.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
                <MessageContent text={text} />
              </article>
            )
          })}
          {isBusy && (
            <p className="thinking-indicator">
              <LoaderCircle aria-hidden="true" />
              {status === 'submitted' ? 'Thinking…' : 'Writing…'}
              <button onClick={() => stop()} type="button">Stop</button>
            </p>
          )}
          <div ref={messageEndRef} />
        </div>
      )}

      <div className="composer-area">
        {attachments.length > 0 && (
          <div aria-label="Uploaded files" className="attachment-list">
            {attachments.map((attachment) => (
              <div className="attachment-item" key={attachment.id}>
                <FileText aria-hidden="true" />
                <span>
                  <strong>{attachment.name}</strong>
                  <small>{formatFileSize(attachment.size)}</small>
                </span>
                <button
                  aria-label={`Delete uploaded file ${attachment.name}`}
                  disabled={removingAttachmentId !== ''}
                  onClick={() => void removeUploadedFile(attachment)}
                  type="button"
                >
                  {removingAttachmentId === attachment.id ? <LoaderCircle className="spin-icon" /> : <X />}
                </button>
              </div>
            ))}
          </div>
        )}
        {attachments.length > 0 && (
          <p className="attachment-disclosure">Files are stored in your account; they aren’t included in BOLI’s response.</p>
        )}
        <form aria-label="Message BOLI AI" className="composer" onSubmit={sendPrompt}>
          <label className="sr-only" htmlFor="prompt-input">Message BOLI AI</label>
          <textarea
            id="prompt-input"
            maxLength={8000}
            onChange={(event) => { setPrompt(event.target.value); onNotice('') }}
            onKeyDown={handleComposerKeyDown}
            placeholder="Ask anything..."
            ref={textareaRef}
            rows={2}
            value={prompt}
          />
          <div className="composer-footer">
            <div className="composer-tools">
              <input
                accept=".jpg,.jpeg,.png,.webp,.pdf,.txt"
                className="sr-only"
                id="attachment-input"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void uploadFile(file)
                }}
                ref={fileInputRef}
                type="file"
              />
              <Button
                aria-label="Upload a file"
                className="attach-button"
                disabled={uploading || isBusy}
                onClick={() => fileInputRef.current?.click()}
                size="icon"
                type="button"
                variant="ghost"
              >
                {uploading ? <LoaderCircle className="spin-icon" /> : <Upload />}
              </Button>
              <Button
                aria-label="Start a voice conversation"
                className="attach-button voice-launch-button"
                disabled={isBusy || !voiceConfig.enabled}
                onClick={() => { stopSpeech(); setVoiceOpen(true) }}
                size="icon"
                type="button"
                title={!voiceConfig.enabled ? 'Configure TARKA_API_KEY or GEMINI_API_KEY to enable voice' : undefined}
                variant="ghost"
              >
                <Mic />
              </Button>
              <span className="composer-hint">Shift + Enter for a new line</span>
            </div>
            <Button
              aria-label="Send message"
              className="send-button"
              disabled={!prompt.trim() || isBusy || uploading}
              size="icon"
              type="submit"
            >
              {isBusy ? <LoaderCircle className="spin-icon" /> : <ArrowUp />}
            </Button>
          </div>
        </form>
        <p className="composer-notice">BOLI can make mistakes. Check important information.</p>
      </div>
      {voiceOpen && (
        <VoiceConversation
          busy={isBusy}
          error={notice}
          onClose={() => {
            voiceReplyPendingRef.current = false
            stopSpeech()
            setVoiceOpen(false)
          }}
          onSend={sendVoiceTranscript}
          onStopSpeech={stopSpeech}
          onToggleSpeech={toggleSpeechPause}
          provider={voiceConfig.provider}
          recentMessages={messages.slice(-4).map((message) => ({
            role: message.role,
            text: message.parts.filter((part) => part.type === 'text').map((part) => part.text).join(''),
          }))}
          selectedVoice={selectedVoice}
          setSelectedVoice={setSelectedVoice}
          speechPaused={speechPaused}
          speechLoading={speechLoadingId !== ''}
          speaking={speakingId !== ''}
          voiceLabel={voiceConfig.voiceLabel}
          voices={voiceConfig.voices}
        />
      )}
    </>
  )
}

function VoiceConversation({
  busy,
  error: responseError,
  onClose,
  onSend,
  onStopSpeech,
  onToggleSpeech,
  provider,
  recentMessages,
  selectedVoice,
  setSelectedVoice,
  speaking,
  speechPaused,
  speechLoading,
  voiceLabel,
  voices,
}: {
  busy: boolean
  error: string
  onClose: () => void
  onSend: (text: string) => void
  onStopSpeech: () => void
  onToggleSpeech: () => void
  provider: 'tarka' | 'gemini'
  recentMessages: Array<{ role: string; text: string }>
  selectedVoice: SpeechVoice
  setSelectedVoice: (voice: SpeechVoice) => void
  speaking: boolean
  speechPaused: boolean
  speechLoading: boolean
  voiceLabel: string
  voices: SpeechVoice[]
}) {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle')
  const [language, setLanguage] = useState<'auto' | 'ne' | 'en'>('auto')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState('')
  const [audioLevels, setAudioLevels] = useState<number[]>(Array(18).fill(0))
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const transcriptionControllerRef = useRef<AbortController | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const cancelledRef = useRef(false)
  const recordingAttemptRef = useRef(0)
  const startedAtRef = useRef(0)
  const meterFrameRef = useRef(0)

  useEffect(() => {
    if (phase !== 'recording') return
    let frame = 0
    const timeData = new Uint8Array(analyserRef.current?.fftSize ?? 1024)
    const sampleLevels = () => {
      const analyser = analyserRef.current
      if (analyser) {
        analyser.getByteTimeDomainData(timeData)
        const levels = Array.from({ length: 18 }, (_, index) => {
          const start = Math.floor(index * timeData.length / 18)
          const end = Math.floor((index + 1) * timeData.length / 18)
          let sum = 0
          for (let sample = start; sample < end; sample += 1) {
            const value = (timeData[sample] - 128) / 128
            sum += value * value
          }
          return Math.min(1, Math.sqrt(sum / Math.max(1, end - start)) * 4)
        })
        setAudioLevels(levels)
      }
      frame = window.requestAnimationFrame(sampleLevels)
      meterFrameRef.current = frame
    }
    sampleLevels()
    const timer = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAtRef.current) / 1000)
      setElapsedSeconds(seconds)
      if (seconds >= 120 && recorderRef.current?.state === 'recording') {
        setPhase('transcribing')
        recorderRef.current.stop()
      }
    }, 250)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearInterval(timer)
    }
  }, [phase])

  useEffect(() => () => {
    cancelledRef.current = true
    recordingAttemptRef.current += 1
    transcriptionControllerRef.current?.abort()
    recorderRef.current?.stop()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      void audioContextRef.current.close()
    }
    window.cancelAnimationFrame(meterFrameRef.current)
  }, [])

  async function startRecording() {
    setError('')
    setTranscript('')
    setElapsedSeconds(0)
    cancelledRef.current = false
    const attempt = ++recordingAttemptRef.current
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser does not support microphone recording. Try an up-to-date Chrome, Edge, or Safari browser.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (cancelledRef.current || attempt !== recordingAttemptRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']
        .find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorderRef.current = recorder
      chunksRef.current = []

      const context = new AudioContext()
      audioContextRef.current = context
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      source.connect(analyser)
      analyserRef.current = analyser

      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) chunksRef.current.push(event.data)
      })
      recorder.addEventListener('stop', () => {
        void finishRecording(recorder.mimeType || mimeType || 'audio/webm', attempt)
      }, { once: true })
      recorder.start(250)
      startedAtRef.current = Date.now()
      setPhase('recording')
    } catch (recordingError) {
      if (cancelledRef.current || attempt !== recordingAttemptRef.current) return
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      setPhase('idle')
      const name = recordingError instanceof DOMException ? recordingError.name : ''
      setError(name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'Microphone access was denied. Allow microphone access for this site in your browser settings, then try again.'
        : name === 'NotFoundError'
          ? 'No microphone was found. Connect a microphone and try again.'
          : name === 'NotReadableError'
            ? 'The microphone is busy in another app. Close that app and try again.'
            : 'Could not start microphone recording. Check your microphone and browser permissions.')
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === 'recording') {
      setPhase('transcribing')
      recorderRef.current.stop()
    }
  }

  function cancelRecording() {
    cancelledRef.current = true
    recordingAttemptRef.current += 1
    transcriptionControllerRef.current?.abort()
    transcriptionControllerRef.current = null
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    releaseMicrophone()
    setPhase('idle')
    setTranscript('')
    setError('')
    setAudioLevels(Array(18).fill(0))
  }

  function releaseMicrophone() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    analyserRef.current = null
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      void audioContextRef.current.close()
    }
    audioContextRef.current = null
    window.cancelAnimationFrame(meterFrameRef.current)
  }

  async function finishRecording(mimeType: string, attempt: number) {
    if (cancelledRef.current || attempt !== recordingAttemptRef.current) return
    const recording = new Blob(chunksRef.current, { type: mimeType })
    chunksRef.current = []
    recorderRef.current = null
    releaseMicrophone()
    setAudioLevels(Array(18).fill(0))
    if (!recording.size) {
      setPhase('idle')
      setError('No audio was captured. Check the microphone and try again.')
      return
    }

    let controller: AbortController | null = null
    try {
      const wav = await convertRecordingToWav(recording)
      if (cancelledRef.current || attempt !== recordingAttemptRef.current) return
      const form = new FormData()
      form.set('audio', wav, 'boli-voice.wav')
      form.set('language', language)
      const requestController = new AbortController()
      controller = requestController
      transcriptionControllerRef.current = requestController
      const response = await fetch('/api/voice/transcribe', { method: 'POST', body: form, signal: requestController.signal })
      const result = await response.json() as { text?: string; error?: string }
      if (cancelledRef.current || attempt !== recordingAttemptRef.current) return
      if (!response.ok) throw new Error(result.error || 'Speech could not be transcribed.')
      if (!result.text?.trim()) throw new Error('No speech was recognized. Try again.')
      setTranscript(result.text.trim())
      setPhase('idle')
    } catch (transcriptionError) {
      if (cancelledRef.current || attempt !== recordingAttemptRef.current) return
      setPhase('idle')
      setError(transcriptionError instanceof Error
        ? transcriptionError.message
        : 'Speech could not be transcribed. Check your connection and try again.')
    } finally {
      if (transcriptionControllerRef.current === controller) transcriptionControllerRef.current = null
    }
  }

  return (
    <div className="voice-backdrop" onMouseDown={(event) => event.target === event.currentTarget && phase === 'idle' && onClose()}>
      <section aria-labelledby="voice-title" aria-modal="true" className="voice-dialog" role="dialog">
        <div className="voice-dialog-header">
          <div className="voice-brand-mark"><AudioLines aria-hidden="true" /></div>
          <Button aria-label="Return to text chat" className="dialog-close" onClick={onClose} size="icon" type="button" variant="ghost"><X /></Button>
        </div>
        <p className="eyebrow">Voice conversation</p>
        <h2 id="voice-title">Talk it through.</h2>
        <p className="voice-description">Speak naturally in Nepali, English, or both. Review the transcript before sending it.</p>

        <div className={`voice-orb voice-orb--${phase === 'recording' ? 'listening' : speaking ? 'speaking' : busy ? 'processing' : phase}`}>
          <Mic aria-hidden="true" />
        </div>
        <div aria-label="Microphone audio level" className="voice-waveform">
          {audioLevels.map((level, index) => (
            <span aria-hidden="true" key={index} style={{ height: `${6 + level * 34}px` }} />
          ))}
        </div>
        <p aria-live="polite" className="voice-status">
          {phase === 'recording'
            ? `Listening · ${formatDuration(elapsedSeconds)}`
            : phase === 'transcribing'
              ? 'Transcribing your recording…'
              : busy
                ? 'BOLI is thinking…'
                : speaking
                  ? 'BOLI is speaking'
                  : 'Ready when you are'}
        </p>

        <label className="voice-language">
          Transcription language
          <select disabled={phase !== 'idle'} onChange={(event) => setLanguage(event.target.value as typeof language)} value={language}>
            <option value="auto">Detect automatically</option>
            <option value="ne">Nepali</option>
            <option value="en">English</option>
          </select>
        </label>

        {voices.length > 0 && (
          <label className="voice-language">
            Read-aloud voice
            <select onChange={(event) => setSelectedVoice(event.target.value as SpeechVoice)} value={selectedVoice}>
              {voices.map((voice) => <option key={voice} value={voice}>{voice}</option>)}
            </select>
          </label>
        )}
        {voices.length === 0 && (
          <p className="voice-provider-label">{voiceLabel} · {provider === 'tarka' ? 'Tarka' : 'Gemini'}</p>
        )}

        {phase === 'recording' && (
          <div className="voice-controls">
            <Button className="voice-cancel" onClick={cancelRecording} type="button" variant="outline"><X /> Cancel recording</Button>
            <Button className="voice-primary" onClick={stopRecording} type="button"><Square /> Finish recording</Button>
          </div>
        )}
        {phase === 'transcribing' && (
          <div className="voice-controls">
            <Button className="voice-cancel" onClick={cancelRecording} type="button" variant="outline">Cancel</Button>
            <Button className="voice-primary" disabled type="button"><LoaderCircle className="spin-icon" /> Transcribing</Button>
          </div>
        )}
        {phase === 'idle' && !transcript && !busy && (
          <Button className="voice-primary voice-start" onClick={() => void startRecording()} type="button">
            <Mic /> Start speaking
          </Button>
        )}
        {busy && (
          <div className="voice-controls">
            <Button className="voice-primary" disabled type="button"><LoaderCircle className="spin-icon" /> BOLI is thinking</Button>
          </div>
        )}
        {(speaking || speechLoading) && (
          <div className="voice-controls">
            {speaking && (
              <Button className="voice-cancel" onClick={onToggleSpeech} type="button" variant="outline">
                {speechPaused ? <Play /> : <Pause />}{speechPaused ? 'Resume' : 'Pause'}
              </Button>
            )}
            <Button className="voice-cancel" onClick={onStopSpeech} type="button" variant="outline">
              <Square /> Stop speaking
            </Button>
          </div>
        )}

        {transcript && (
          <div className="voice-transcript">
            <label htmlFor="voice-transcript">Review your transcription</label>
            <textarea
              autoFocus
              id="voice-transcript"
              onChange={(event) => setTranscript(event.target.value)}
              rows={4}
              value={transcript}
            />
            <div className="voice-controls">
              <Button className="voice-cancel" onClick={() => setTranscript('')} type="button" variant="outline">Record again</Button>
              <Button
                className="voice-primary"
                disabled={!transcript.trim() || busy}
                onClick={() => {
                  onSend(transcript)
                  setTranscript('')
                }}
                type="button"
              >
                <ArrowUp /> Send to BOLI
              </Button>
            </div>
          </div>
        )}

        {recentMessages.length > 0 && (
          <div aria-label="Recent conversation context" className="voice-recent">
            <span>RECENT CONTEXT</span>
            {recentMessages.slice(-2).map((message, index) => (
              <p key={`${message.role}-${index}`}><strong>{message.role === 'user' ? 'You' : 'BOLI'}</strong> {message.text.slice(0, 120)}</p>
            ))}
          </div>
        )}
        {speechLoading && <p aria-live="polite" className="voice-provider-label">Preparing BOLI’s spoken reply…</p>}
        {responseError && !busy && <p aria-live="assertive" className="voice-error">{responseError}</p>}
        {error && <p aria-live="assertive" className="voice-error">{error}</p>}
        <p className="voice-privacy">Audio is sent to the configured provider for transcription. BOLI does not retain recordings; provider data policies apply.</p>
      </section>
    </div>
  )
}

function MessageContent({ text }: { text: string }) {
  const blocks = text.split(/(```[\s\S]*?```)/g)
  return (
    <div className="message-body">
      {blocks.map((block, blockIndex) => {
        if (block.startsWith('```')) {
          const match = block.match(/^```([\w-]*)\n?([\s\S]*?)```$/)
          return (
            <pre key={blockIndex}>
              {match?.[1] && <span className="code-language">{match[1]}</span>}
              <code>{match?.[2] ?? block.replace(/^```|```$/g, '')}</code>
            </pre>
          )
        }
        return block.split(/\n{2,}/).filter(Boolean).map((paragraph, paragraphIndex) => (
          <p key={`${blockIndex}-${paragraphIndex}`}>{renderInline(paragraph)}</p>
        ))
      })}
    </div>
  )
}

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={index}>{part.slice(1, -1)}</code>
    }
    return <span key={index}>{part}</span>
  })
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

async function convertRecordingToWav(recording: Blob): Promise<Blob> {
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData(await recording.arrayBuffer())
    const sampleRate = 16_000
    const sampleCount = Math.floor(decoded.duration * sampleRate)
    if (sampleCount < 1) throw new Error('No audio was captured. Try speaking a little longer.')

    const pcm = new Int16Array(sampleCount)
    const sourceChannels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index))
    for (let targetIndex = 0; targetIndex < sampleCount; targetIndex += 1) {
      const sourcePosition = targetIndex * decoded.sampleRate / sampleRate
      const sourceIndex = Math.floor(sourcePosition)
      const fraction = sourcePosition - sourceIndex
      let sample = 0
      for (const channel of sourceChannels) {
        const first = channel[sourceIndex] ?? 0
        const second = channel[sourceIndex + 1] ?? first
        sample += first + (second - first) * fraction
      }
      sample /= sourceChannels.length
      const bounded = Math.max(-1, Math.min(1, sample))
      pcm[targetIndex] = Math.round(bounded < 0 ? bounded * 0x8000 : bounded * 0x7fff)
    }

    const wav = new ArrayBuffer(44 + pcm.byteLength)
    const view = new DataView(wav)
    const write = (offset: number, value: string) => {
      for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index))
    }
    write(0, 'RIFF')
    view.setUint32(4, wav.byteLength - 8, true)
    write(8, 'WAVE')
    write(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    write(36, 'data')
    view.setUint32(40, pcm.byteLength, true)
    new Int16Array(wav, 44).set(pcm)
    return new Blob([wav], { type: 'audio/wav' })
  } finally {
    await context.close()
  }
}
