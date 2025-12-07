import { Context, Schema } from 'koishi'

export const name = 'hoogle'

export interface Config {
  endpoint: string
  maxResults: number
}

export const Config: Schema<Config> = Schema.object({
  endpoint: Schema.string()
    .default('https://hoogle.haskell.org')
    .description('Hoogle HTTP endpoint'),
  maxResults: Schema.number()
    .default(5)
    .min(1)
    .max(20)
    .description('Default number of results to show'),
})

/**
 * Hoogle JSON result (approximate shape).
 * We only use the fields we care about.
 */
interface HoogleResult {
  item?: string        // signature + name, e.g. "map :: (a -> b) -> [a] -> [b]"
  docs?: string        // documentation, plain text when format=text
  location?: string    // source location (module, package, etc.)
  module?: { name: string, url: string }
  package?: { name: string, url: string }
  url?: string         // direct link to the item (if present)
}

/**
 * Main entry point
 */
export function apply(ctx: Context, config: Config) {
  ctx
    .command('hoogle <query:text>', 'Search Haskell API on Hoogle')
    .alias('h')
    .option('n', '-n <count:number>  number of results to show')
    .example('hoogle map')
    .example('hoogle (a -> b) -> [a] -> [b]')
    .action(async ({ options }, query) => {
      if (!query) {
        return 'Usage: hoogle <query>\nExample: hoogle map'
      }

      const count =
        Math.min(
          Math.max(options.n ?? config.maxResults, 1),
          20,
        )

      const url =
        `${config.endpoint}/?hoogle=${encodeURIComponent(query)}` +
        `&mode=json&format=text&count=${count}`

      let results: HoogleResult[]
      try {
        results = await ctx.http.get<HoogleResult[]>(url)
      } catch (err) {
        ctx.logger('hoogle').warn(err)
        return 'Failed to query Hoogle (network error).'
      }

      if (!results?.length) {
        return `No Hoogle results for: ${query}`
      }

      const lines: string[] = []

      results.slice(0, count).forEach((r, i) => {
        const idx = i + 1

        const signature = (r.item ?? '').split('\n')[0].trim()
        const docs = (r.docs ?? '')
          .split('\n')
          .map(s => s.trim())
          .filter(Boolean)
          .slice(0, 3)
          .join(' ')

        // Extract identifier from signature:
        // e.g. "map :: (a -> b) -> ..." → "map"
        const ident = (() => {
          if (!signature) return null
          const m = signature.match(/^(\S+)\s*::/)
          return m ? m[1] : signature.split(/\s+/)[0]
        })()

        // Extract module name if available
        const moduleName = r.module?.name || null

        // Build a qualified name (module.name or ident alone)
        const qualified =
          moduleName && ident ? `${moduleName}.${ident}` :
            ident ? ident :
              '(unknown)'

        const parts: string[] = []

        parts.push(`${idx}. ${signature}`)
        if (docs) parts.push(docs)
        parts.push(`[[${qualified}]]`)

        lines.push(parts.join('\n'))
      })

      return lines.join('\n\n')
    })
}
