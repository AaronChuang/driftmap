// The start page: open a repository, or one opened before. The app's Rust side does the work and shows the viewer.
const {invoke} = globalThis.__TAURI__.core
const {listen} = globalThis.__TAURI__.event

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
