/// <reference lib="deno.ns" />

// deno-lint-ignore-file no-explicit-any

import { describe, it } from "@std/testing/bdd"
import { assertEquals } from "@std/assert"

import {
    createElement,
    prepareVNodeForRendering,
    prepareHTMLVNodeForRendering,
    renderServerVNode,
    SafeText,
    DynamicServerComponent,
    AsyncRenderObject,
    type EmptyAttrs,
    type StaticServerComponent,
    type ServerVNode,
} from "@velotype/velossr/jsx-runtime"

const decoder = new TextDecoder()

function sleep(milliseconds: number) {
    return new Promise(resolve => setTimeout(resolve, milliseconds))
}

/** Render a raw (unprepared) ServerVNode straight to a string - this is the same path a DynamicServerComponent's own render() return value goes through. */
async function renderToString(node: ServerVNode, request: Request = new Request("http://localhost/"), context: any = {}): Promise<string> {
    const bytes = await renderServerVNode(node, request, context).toArrayBuffer()
    return decoder.decode(bytes)
}

describe("HTML text escaping", () => {
    it("escapes quote, ampersand, and less-than but leaves greater-than untouched in text nodes", async () => {
        const html = await renderToString(<div>{'a " b & c < d > e'}</div>)
        assertEquals(html, '<div>a &quot; b &amp; c &lt; d > e</div>')
    })
    it("leaves plain text with no special characters untouched", async () => {
        const html = await renderToString(<div>plain text</div>)
        assertEquals(html, "<div>plain text</div>")
    })
})

describe("conditional rendering", () => {
    it("renders nothing for false, null, and undefined children, so {condition && <div/>} works", async () => {
        const html = await renderToString(<ul>{false && <li>hidden</li>}{null}{undefined}<li>shown</li></ul>)
        assertEquals(html, "<ul><li>shown</li></ul>")
    })
    it("renders nothing for false in a prepared page too", async () => {
        const show = false
        const prepared = prepareVNodeForRendering(<ul>{show && <li>hidden</li>}<li>shown</li></ul>)
        assertEquals(decoder.decode(await renderServerVNode(prepared, new Request("http://localhost/"), {}).toArrayBuffer()), "<ul><li>shown</li></ul>")
    })
    it("renders nothing for false returned by a DynamicServerComponent", async () => {
        class Maybe extends DynamicServerComponent<EmptyAttrs> {
            override render() {
                return <>{false}<b>shown</b></>
            }
        }
        assertEquals(await renderToString(<div><Maybe/></div>), "<div><b>shown</b></div>")
    })
    it("still writes 0 and true as text, as Velotype does", async () => {
        assertEquals(await renderToString(<div>{0}{true}</div>), "<div>0true</div>")
    })
})

describe("HTML attribute rendering", () => {
    it("escapes quotes in attribute values", async () => {
        const html = await renderToString(<div title='say "hi"'></div>)
        assertEquals(html, '<div title="say &quot;hi&quot;"></div>')
    })
    it("escapes ampersands in attribute values so that browsers do not decode character references", async () => {
        // The braces are needed: a JSX string attribute would decode &lt; to <
        // deno-lint-ignore jsx-curly-braces
        const html = await renderToString(<a title={"a &lt; b & c"} href="/search?q=1&lang=en"></a>)
        assertEquals(html, '<a title="a &amp;lt; b &amp; c" href="/search?q=1&amp;lang=en"></a>')
    })
    it("escapes ampersands and quotes in style object values", async () => {
        const html = await renderToString(<div style={{ fontFamily: '"A&B Sans"' }}></div>)
        assertEquals(html, '<div style="font-family:&quot;A&amp;B Sans&quot;"></div>')
    })
    it("strips invalid characters from attribute names", async () => {
        const html = await renderToString(createElement("div", { "bad name!": "x" }, []))
        assertEquals(html, '<div badname="x"></div>')
    })
    it("omits event listener attributes instead of throwing", async () => {
        const html = await renderToString(createElement("button", { onClick: () => {} }, ["click me"]))
        assertEquals(html, "<button>click me</button>")
    })
    it("renders a true boolean attribute bare and omits a false one", async () => {
        const html = await renderToString(createElement("input", { disabled: true, required: false }, []))
        assertEquals(html, "<input disabled>")
    })
    it("converts a style object from camelCase keys to kebab-case css", async () => {
        const html = await renderToString(<div style={{ display: "flex", marginTop: 4 }}></div>)
        assertEquals(html, '<div style="display:flex;margin-top:4"></div>')
    })
    it("keeps an empty string value, so alt=\"\" marks an image as decorative", async () => {
        const html = await renderToString(<img src="/logo.svg" alt=""/>)
        assertEquals(html, '<img src="/logo.svg" alt>')
    })
    it("keeps a zero value", async () => {
        const html = await renderToString(createElement("input", { type: "number", tabindex: 0, min: 0, value: 0 }, []))
        assertEquals(html, '<input type="number" tabindex="0" min="0" value="0">')
    })
    it("omits null and undefined values", async () => {
        const html = await renderToString(createElement("div", { title: null, lang: undefined }, []))
        assertEquals(html, "<div></div>")
    })
    it("omits a function value that is not an event listener", async () => {
        const html = await renderToString(createElement("div", { title: () => "x" }, []))
        assertEquals(html, "<div></div>")
    })
    it("writes aria- and data- booleans as true and false", async () => {
        const html = await renderToString(createElement("button", { "aria-expanded": false, "aria-hidden": true, "data-open": false }, []))
        assertEquals(html, '<button aria-expanded="false" aria-hidden="true" data-open="false"></button>')
    })
    it("keeps custom property names as written and prefixes webkit properties", async () => {
        const html = await renderToString(<div style={{ "--brandColor": "red", webkitLineClamp: 2 }}></div>)
        assertEquals(html, '<div style="--brandColor:red;-webkit-line-clamp:2"></div>')
    })
    it("omits null and undefined style values", async () => {
        const html = await renderToString(<div style={{ color: null, marginTop: undefined, display: "flex" }}></div>)
        assertEquals(html, '<div style="display:flex"></div>')
    })
})

describe("void elements", () => {
    it("self-closes void elements with no children and no closing tag", async () => {
        const html = await renderToString(<div><img src="a.png" alt="x" /><br /></div>)
        assertEquals(html, '<div><img src="a.png" alt="x"><br></div>')
    })
})

describe("children handling", () => {
    it("drops null and undefined children without a trace", async () => {
        const html = await renderToString(<div>{null}before{undefined}after{null}</div>)
        assertEquals(html, "<div>beforeafter</div>")
    })
    it("flattens nested arrays and fragments", async () => {
        const html = await renderToString(<div>{[["a", ["b"]], <>{"c"}</>]}</div>)
        assertEquals(html, "<div>abc</div>")
    })
})

describe("SafeText", () => {
    it("passes text through completely unescaped", async () => {
        const html = await renderToString(<div>{new SafeText("<b>&raw</b>")}</div>)
        assertEquals(html, "<div><b>&raw</b></div>")
    })
})

describe("DynamicServerComponent", () => {
    class SyncComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(): ServerVNode {
            return <span id="sync">sync value</span>
        }
    }
    it("renders a component whose render() returns synchronously", async () => {
        const html = await renderToString(<div><SyncComponent /></div>)
        assertEquals(html, '<div><span id="sync">sync value</span></div>')
    })

    class AsyncComponent extends DynamicServerComponent<EmptyAttrs> {
        override async render(): Promise<ServerVNode> {
            await sleep(10)
            return <span id="async">async value</span>
        }
    }
    it("renders a component whose render() resolves asynchronously", async () => {
        const html = await renderToString(<div><AsyncComponent /></div>)
        assertEquals(html, '<div><span id="async">async value</span></div>')
    })

    class SyncThrowComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(): ServerVNode {
            // Thrown directly, not via a rejected Promise - render() is not async here.
            throw new Error("synchronous failure")
        }
        override onFail(): ServerVNode {
            return <span id="fallback">sync fallback</span>
        }
    }
    it("catches a genuinely synchronous throw from render() and calls onFail()", async () => {
        const html = await renderToString(<div><SyncThrowComponent /></div>)
        assertEquals(html, '<div><span id="fallback">sync fallback</span></div>')
    })

    class AsyncThrowComponent extends DynamicServerComponent<EmptyAttrs> {
        override async render(): Promise<ServerVNode> {
            await sleep(10)
            throw new Error("async failure")
        }
        override onFail(): ServerVNode {
            return <span id="fallback">async fallback</span>
        }
    }
    it("catches an asynchronous rejection from render() and calls onFail()", async () => {
        const html = await renderToString(<div><AsyncThrowComponent /></div>)
        assertEquals(html, '<div><span id="fallback">async fallback</span></div>')
    })

    class DefaultOnFailComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(): ServerVNode {
            throw new Error("no custom onFail")
        }
    }
    it("renders nothing when onFail() is not overridden", async () => {
        const html = await renderToString(<div id="wrap"><DefaultOnFailComponent /></div>)
        assertEquals(html, '<div id="wrap"></div>')
    })

    it("isolates a failing component from its siblings", async () => {
        const html = await renderToString(<div>
            <span id="before">before</span>
            <SyncThrowComponent />
            <span id="after">after</span>
        </div>)
        assertEquals(html, '<div><span id="before">before</span><span id="fallback">sync fallback</span><span id="after">after</span></div>')
    })

    class RequestEchoComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(_attrs: Readonly<EmptyAttrs>, _children: ServerVNode[], request: Request): ServerVNode {
            return <span id="url">{request.url}</span>
        }
    }
    it("gives render() access to the real Request", async () => {
        const html = await renderToString(<RequestEchoComponent />, new Request("http://localhost/some/path"))
        assertEquals(html, '<span id="url">http://localhost/some/path</span>')
    })

    class ContextEchoComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(_attrs: Readonly<EmptyAttrs>, _children: ServerVNode[], _request: Request, context: any): ServerVNode {
            return <span id="ctx">{context.value}</span>
        }
    }
    it("gives render() access to the real context", async () => {
        const html = await renderToString(<ContextEchoComponent />, undefined, { value: "ctx-value" })
        assertEquals(html, '<span id="ctx">ctx-value</span>')
    })
})

describe("AsyncRenderObject", () => {
    class SharedValueComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(_attrs: Readonly<EmptyAttrs>, _children: ServerVNode[], request: Request, context: any): ServerVNode {
            const shared = new AsyncRenderObject<string>(
                (async () => { await sleep(10); return "shared" })(),
                request,
                context,
            )
            return <div>
                <span id="one">{shared.render((data) => Promise.resolve(<>{data}-one</>))}</span>
                <span id="two">{shared.render((data) => Promise.resolve(<>{data}-two</>))}</span>
            </div>
        }
    }
    it("resolves one shared promise into multiple render locations", async () => {
        const html = await renderToString(<SharedValueComponent />)
        assertEquals(html, '<div><span id="one">shared-one</span><span id="two">shared-two</span></div>')
    })

    class FailingSharedValueComponent extends DynamicServerComponent<EmptyAttrs> {
        override render(_attrs: Readonly<EmptyAttrs>, _children: ServerVNode[], request: Request, context: any): ServerVNode {
            const shared = new AsyncRenderObject<string>(
                (async () => { await sleep(10); throw new Error("shared failure") })(),
                request,
                context,
                () => <span id="one">fallback</span>,
            )
            return shared.render((data) => Promise.resolve(<span id="one">{data}</span>))
        }
    }
    it("falls back to the provided onFail when the underlying promise rejects", async () => {
        const html = await renderToString(<FailingSharedValueComponent />)
        assertEquals(html, '<span id="one">fallback</span>')
    })
})

describe("prepare-once, render-many", () => {
    class SlowComponent extends DynamicServerComponent<EmptyAttrs> {
        override async render(): Promise<ServerVNode> {
            await sleep(10)
            return <span id="slow">slow value</span>
        }
    }
    const expected = '<!DOCTYPE html><div><span id="fast">fast value</span><span id="slow">slow value</span></div>'

    it("renders the same prepared tree correctly across multiple independent requests", async () => {
        const prepared = prepareHTMLVNodeForRendering(<div><span id="fast">fast value</span><SlowComponent /></div>)
        const first = decoder.decode(await renderServerVNode(prepared, new Request("http://localhost/a"), {}).toArrayBuffer())
        const second = decoder.decode(await renderServerVNode(prepared, new Request("http://localhost/b"), {}).toArrayBuffer())
        assertEquals(first, expected)
        assertEquals(second, expected)
    })

    it("produces identical bytes whether rendered as a stream or all at once", async () => {
        const request = new Request("http://localhost/")
        const buffered = decoder.decode(
            await renderServerVNode(prepareHTMLVNodeForRendering(<div><span id="fast">fast value</span><SlowComponent /></div>), request, {}).toArrayBuffer(),
        )

        const stream = renderServerVNode(prepareHTMLVNodeForRendering(<div><span id="fast">fast value</span><SlowComponent /></div>), request, {}).toReadableStream()
        const reader = stream.getReader()
        const chunks: Uint8Array[] = []
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
        }
        const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
        const streamed = new Uint8Array(totalLength)
        let offset = 0
        for (const chunk of chunks) {
            streamed.set(chunk, offset)
            offset += chunk.length
        }

        assertEquals(buffered, expected)
        assertEquals(decoder.decode(streamed), expected)
    })
})

describe("prepareVNodeForRendering", () => {
    it("compacts a fully static tree into Uint8Array chunks ahead of render time", () => {
        const prepared = prepareVNodeForRendering(<div id="a"><span>x</span></div>)
        for (const chunk of prepared) {
            assertEquals(chunk instanceof Uint8Array, true)
        }
        const html = prepared.map(chunk => decoder.decode(chunk as Uint8Array)).join("")
        assertEquals(html, '<div id="a"><span>x</span></div>')
    })
    it("leaves a DynamicVNodeElement unresolved rather than rendering it early", () => {
        class UnresolvedComponent extends DynamicServerComponent<EmptyAttrs> {
            override render(): ServerVNode {
                return <span id="dyn">dyn</span>
            }
        }
        const prepared = prepareVNodeForRendering(<div><UnresolvedComponent /></div>)
        // Two chunks: the opening "<div>" and the closing "</div>" straddle the unresolved component
        assertEquals(prepared.length, 3)
        assertEquals(decoder.decode(prepared[0] as Uint8Array), "<div>")
        assertEquals(prepared[1] instanceof Uint8Array, false)
        assertEquals(decoder.decode(prepared[2] as Uint8Array), "</div>")
    })
})

/** Run fn with console.error replaced, returning the messages it would have logged */
async function captureErrors(fn: () => Promise<void>): Promise<string[]> {
    const errors: string[] = []
    const original = console.error
    console.error = (...args: unknown[]) => { errors.push(String(args[0])) }
    try {
        await fn()
    } finally {
        console.error = original
    }
    return errors
}

describe("<script> and <style> contents", () => {
    it("writes script text as is, without HTML escaping", async () => {
        const html = await renderToString(<script>{"if (1 < 2 && 3 > 2) { run() }"}</script>)
        assertEquals(html, "<script>if (1 < 2 && 3 > 2) { run() }</script>")
    })
    it("writes the < of </script and <!-- in a script as \\u003c, in any case", async () => {
        const html = await renderToString(<script>{"a = '</script>'; b = '</SCRIPT>'; c = '<!--'"}</script>)
        assertEquals(html, "<script>a = '\\u003c/script>'; b = '\\u003c/SCRIPT>'; c = '\\u003c!--'</script>")
    })
    it("round trips JSON in a script, whatever its strings contain", async () => {
        const data = {label: "a </script><b>x</b> <!-- <script> & c > d", list: [1, "<"]}
        const html = await renderToString(<script type="application/json">{JSON.stringify(data)}</script>)
        const json = html.slice(html.indexOf(">") + 1, html.lastIndexOf("</script>"))
        assertEquals(json.includes("</script"), false)
        assertEquals(JSON.parse(json), data)
    })
    it("writes style text as is, and </style as <\\/style", async () => {
        const html = await renderToString(<style>{'div > p::after { content: "</style>"; }'}</style>)
        assertEquals(html, '<style>div > p::after { content: "<\\/style>"; }</style>')
    })
    it("uses the script escaping for nested arrays and Function Component text", async () => {
        const Snippet: StaticServerComponent<EmptyAttrs> = () => "x = 1 < 2"
        const html = await renderToString(<script>{["a && b", ["'</script>'"]]}<Snippet/></script>)
        assertEquals(html, "<script>a && b'\\u003c/script>'x = 1 < 2</script>")
    })
    it("skips an element inside a script or style, and logs an error", async () => {
        let html = ""
        const errors = await captureErrors(async () => {
            html = await renderToString(<script>a()<b>not code</b></script>)
        })
        assertEquals(html, "<script>a()</script>")
        assertEquals(errors.length, 1)
    })
    it("uses the script escaping for a DynamicServerComponent inside a script", async () => {
        class Data extends DynamicServerComponent<EmptyAttrs> {
            override async render(): Promise<ServerVNode> {
                await sleep(5)
                return JSON.stringify({label: "</script> & <b>"})
            }
        }
        const html = await renderToString(<script type="application/json"><Data/></script>)
        assertEquals(html, '<script type="application/json">{"label":"\\u003c/script> & <b>"}</script>')
    })
    it("skips an AsyncRenderObject inside a script, whose output is already HTML text", async () => {
        class Shared extends DynamicServerComponent<EmptyAttrs> {
            override render(_attrs: Readonly<EmptyAttrs>, _children: ServerVNode[], request: Request, context: any): ServerVNode {
                const shared = new AsyncRenderObject<string>(Promise.resolve("x"), request, context)
                return <script>a(){shared.render((data) => Promise.resolve(data))}</script>
            }
        }
        let html = ""
        const errors = await captureErrors(async () => {
            html = await renderToString(<Shared/>)
        })
        assertEquals(html, "<script>a()</script>")
        assertEquals(errors.length, 1)
    })
})

describe("Component output escaping", () => {
    const input = "<img src=x onerror=alert(1)> & more"
    const escaped = "&lt;img src=x onerror=alert(1)> &amp; more"
    it("escapes a string returned by a StaticServerComponent once", async () => {
        const Text: StaticServerComponent<EmptyAttrs> = () => input
        assertEquals(await renderToString(<p><Text/></p>), `<p>${escaped}</p>`)
    })
    it("escapes the strings in an Array returned by a StaticServerComponent once", async () => {
        const Texts: StaticServerComponent<EmptyAttrs> = () => [input, <>{input}</>]
        assertEquals(await renderToString(<p><Texts/></p>), `<p>${escaped}${escaped}</p>`)
    })
    it("escapes text returned by a StaticServerComponent at the top level", async () => {
        const Text: StaticServerComponent<EmptyAttrs> = () => input
        assertEquals(await renderToString(<Text/>), escaped)
        const prepared = decoder.decode(await renderServerVNode(prepareVNodeForRendering(<Text/>), new Request("http://localhost/"), {}).toArrayBuffer())
        assertEquals(prepared, escaped)
    })
    it("escapes a string, an Array, and a fragment returned by a DynamicServerComponent", async () => {
        class AsString extends DynamicServerComponent<EmptyAttrs> { override render() { return input } }
        class AsArray extends DynamicServerComponent<EmptyAttrs> { override render() { return [input] } }
        class AsFragment extends DynamicServerComponent<EmptyAttrs> { override render() { return <>{input}</> } }
        class AsFallback extends DynamicServerComponent<EmptyAttrs> {
            override render(): ServerVNode { throw new Error("failed") }
            override onFail() { return [input] }
        }
        let html = ""
        await captureErrors(async () => {
            html = await renderToString(<div><AsString/>|<AsArray/>|<AsFragment/>|<AsFallback/></div>)
        })
        assertEquals(html, `<div>${escaped}|${escaped}|${escaped}|${escaped}</div>`)
    })
    it("escapes an Array returned by an AsyncRenderObject's render function", async () => {
        class Shared extends DynamicServerComponent<EmptyAttrs> {
            override render(_attrs: Readonly<EmptyAttrs>, _children: ServerVNode[], request: Request, context: any): ServerVNode {
                const shared = new AsyncRenderObject<string>(Promise.resolve(input), request, context)
                return <p>{shared.render((data) => Promise.resolve([data]))}</p>
            }
        }
        assertEquals(await renderToString(<Shared/>), `<p>${escaped}</p>`)
    })
    it("does not escape SafeText", async () => {
        const Raw: StaticServerComponent<EmptyAttrs> = () => new SafeText("<b>bold</b>")
        assertEquals(await renderToString(<p><Raw/></p>), "<p><b>bold</b></p>")
    })
})

describe("CSP nonce on <script> and <style>", () => {
    const NONCE = "rAnd0m+N0nce/Value12=="
    it("puts the render context's csp_nonce on every <script> and <style> element", async () => {
        const html = await renderToString(<div><script>go()</script><style>{"p{}"}</style><script src="/a.js" type="module"></script></div>, undefined, {csp_nonce: NONCE})
        assertEquals(html, `<div><script nonce="${NONCE}">go()</script><style nonce="${NONCE}">p{}</style><script src="/a.js" type="module" nonce="${NONCE}"></script></div>`)
    })
    it("writes no nonce without one, and none that isn't a nonce's shape", async () => {
        assertEquals(await renderToString(<script>go()</script>), "<script>go()</script>")
        assertEquals(await renderToString(<script>go()</script>, undefined, {csp_nonce: `x" onload="evil()`}), "<script>go()</script>")
    })
    it("leaves an element's own nonce alone", async () => {
        assertEquals(await renderToString(<script nonce="mine">go()</script>, undefined, {csp_nonce: NONCE}), `<script nonce="mine">go()</script>`)
    })
    it("gives each render of a page prepared once its own nonce", async () => {
        const prepared = prepareHTMLVNodeForRendering(<html><head><script>go()</script></head></html>)
        const a = decoder.decode(await renderServerVNode(prepared, new Request("http://localhost/"), {csp_nonce: "AAAAAAAAAAAAAAAAAAAAAA=="}).toArrayBuffer())
        const b = decoder.decode(await renderServerVNode(prepared, new Request("http://localhost/"), {csp_nonce: "BBBBBBBBBBBBBBBBBBBBBB=="}).toArrayBuffer())
        assertEquals(a, `<!DOCTYPE html><html><head><script nonce="AAAAAAAAAAAAAAAAAAAAAA==">go()</script></head></html>`)
        assertEquals(b, `<!DOCTYPE html><html><head><script nonce="BBBBBBBBBBBBBBBBBBBBBB==">go()</script></head></html>`)
    })
    it("never puts a nonce on markup written as SafeText or text - only on elements velossr makes", async () => {
        const html = await renderToString(<div>{new SafeText("<script>raw()</script>")}{"<script>text()</script>"}</div>, undefined, {csp_nonce: NONCE})
        assertEquals(html, "<div><script>raw()</script>&lt;script>text()&lt;/script></div>")
    })
    it("reaches a DynamicServerComponent's output too", async () => {
        class Late extends DynamicServerComponent<EmptyAttrs> {
            override render() {return <script>late()</script>}
        }
        assertEquals(await renderToString(<div><Late/></div>, undefined, {csp_nonce: NONCE}), `<div><script nonce="${NONCE}">late()</script></div>`)
    })
})
