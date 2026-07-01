import puppeteer, { Page } from "puppeteer"
import { glob } from 'glob'
import path from 'path'

const EXTENSION_REGEX = /\..[^.]*$/
const REST_REGEX = /\/\[\[\.\.\..*\]\]$/g
const INDEX_REGEX = /(?:^|\/)index/g

const browser = await puppeteer.launch({
  args: ['--no-startup-window', '--disable-web-security', '--force-color-profile=srgb', '--no-sandbox', '--disable-setuid-sandbox', '--ignore-certificate-errors'],
  waitForInitialPage: false,
  headless: false,
  devtools: true,
  acceptInsecureCerts: true // Needed for `postData` reading
})

const oldCWD = process.cwd()
process.chdir(path.resolve(process.cwd(), './src/pages'))
process.once('exit', () => process.chdir(oldCWD)) // SEE: https://github.com/oven-sh/bun/issues/19163

const directories = glob('**/*.*', {
  ignore: ['**/_*']
})

const ctx = await browser.createBrowserContext()

const pages = await Promise.all(Array.from({ length: 4 }, () => ctx.newPage()))

function getPage () {
  return new Promise<Page>((resolve) => {
    const interval = setInterval(() => {
      if (pages.length) {
        resolve(pages.splice(0, 1)[0])
        clearInterval(interval)
      }
    }, 100);
  })
}

let paused = false
async function testRoute (route: string) {
  if (paused) await Bun.sleep(3000)
  route = route.replace(EXTENSION_REGEX, '')
    .replaceAll(REST_REGEX, '')
    .replaceAll(INDEX_REGEX, '')

  const page = await getPage()

  page.on('requestfailed', (req) => {
    if (req.response()?.status() === 404 || req.failure()?.errorText === 'net::ERR_ABORTED') return

    console.error(req.failure())
    paused = true
  })
  page.on('pageerror', (err) => {
    console.error(err)
    paused = true
  })

  page.evaluate(`window.next.router.push('/${route}')`)
    .catch(() => page.goto('http://localhost:3000' + '/' + route))

  await page.waitForNetworkIdle({ timeout: 30000, idleTime: 600 })

  // Release page
  pages.push(page)
}

// 10 iterations to be safe
for (let i = 0; i < 10; ++i) {
  const promises = []

  for (const dir of await directories) promises.push(testRoute(dir))

  await Promise.allSettled(promises)
}
