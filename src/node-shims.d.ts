declare module 'node:child_process' {
  export interface ExecFileOptions {
    encoding?: 'utf8' | 'utf-8' | 'buffer'
    timeout?: number
    maxBuffer?: number
    windowsHide?: boolean
    env?: Record<string, string | undefined>
  }
  export function execFile(
    file: string,
    args: readonly string[] | null | undefined,
    options: ExecFileOptions,
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): unknown
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
}

declare module 'node:path' {
  export const delimiter: string
  export function basename(path: string): string
  export function dirname(path: string): string
  export function join(...paths: string[]): string
  export function resolve(...paths: string[]): string
  const pathDefault: {
    readonly delimiter: string
    basename(path: string): string
    dirname(path: string): string
    join(...paths: string[]): string
    resolve(...paths: string[]): string
  }
  export default pathDefault
}

declare module 'node:util' {
  export function promisify<A1, A2, A3, R1, R2>(
    fn: (a1: A1, a2: A2, a3: A3, cb: (err: Error | null, r1: R1, r2: R2) => void) => unknown
  ): (a1: A1, a2: A2, a3: A3) => Promise<{ stdout: R1; stderr: R2 }>
}

declare namespace NodeJS {
  interface ProcessEnv {
    [key: string]: string | undefined
  }
}

declare const process: {
  readonly env: NodeJS.ProcessEnv
  readonly platform: string
  readonly execPath: string
}

interface Buffer {
  readonly byteLength: number
  readonly length: number
  toString(encoding?: string): string
}

declare const Buffer: {
  isBuffer(value: unknown): value is Buffer
  from(data: ArrayBuffer | ArrayBufferView | string, encoding?: string): Buffer
}
