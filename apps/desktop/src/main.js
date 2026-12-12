// The start page: open a repository, or one opened before. The app's Rust side does the work and shows the viewer.
const {invoke} = globalThis.__TAURI__.core
const {listen} = globalThis.__TAURI__.event

/** The page's words in each language the app speaks, by `data-text` key; `note` names the folder between its parts. */
const WORDS = {
  'zh-TW': {
    lede: '用架構圖審查程式碼變更。',
    open: '開啟專案…',
    recent: '最近開啟',
    note: [
      'Driftmap 會用專案自己的 .NET 與 Node.js 工具鏈建置 C# 與 TypeScript 專案，所以這兩者需要先安裝。它把 projections 寫在專案的 ',
      '資料夾，並讓 Git 忽略這個資料夾。',
    ],
  },
  en: {
    lede: 'Review code changes through architecture diagrams.',
    open: 'Open Repository…',
    recent: 'Recent',
    note: [
      "Driftmap builds a repository's C# and TypeScript projects with their own .NET and Node.js toolchains, so they need to be installed. It writes its projections to the repository's ",
      ' folder, which Git is told to ignore.',
    ],
  },
}

/** Shows the page in `tag`'s language. */
function speak(tag) {
  const words = WORDS[tag] ?? WORDS.en
  document.documentElement.lang = tag
  for (const element of document.querySelectorAll('[data-text]')) {
    const key = element.dataset.text
    if (key === 'note') {
      const folder = document.createElement('code')
      folder.textContent = '.projections'
      element.replaceChildren(words.note[0], folder, words.note[1])
    } else element.textContent = words[key]
  }
}

// Where this page is served from differs by platform; the app returns here from a viewer. The page works without it.
invoke('note_start_page', {url: location.href}).catch(error => console.error(error))
speak(await invoke('current_language'))
listen('language', event => {
  speak(event.payload)
})

const status = document.getElementById('status')
const error = document.getElementById('error')
const buttons = () => [...document.querySelectorAll('button')]

/** Runs an open command with the buttons disabled, showing its failure. */
async function run(command, args) {
  error.textContent = ''
  for (const button of buttons()) button.disabled = true
  try {
    await invoke(command, args)
  } catch (failure) {
    error.textContent = String(failure)
    status.textContent = ''
  } finally {
    for (const button of buttons()) button.disabled = false
  }
}

document.getElementById('open').addEventListener('click', () => run('choose_repository'))

listen('status', event => {
  status.textContent = event.payload
})

const recent = await invoke('recent_repositories')
if (recent.length > 0) {
  const section = document.getElementById('recent')
  const list = section.querySelector('ul')
  for (const path of recent) {
    const item = document.createElement('li')
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'recent'
    button.textContent = path.split(/[\\/]/u).pop()
    button.title = path
    button.addEventListener('click', () => run('open_repository', {path}))
    const where = document.createElement('span')
    where.textContent = path
    item.append(button, where)
    list.append(item)
  }
  section.hidden = false
}
