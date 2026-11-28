// deno-lint-ignore-file no-explicit-any

import type { StyleAttrType } from "../jsx-types/dom-types.d.ts"

/** Type used to represent pass-through id to an underlying Element of a Component */
export type IdAttr = {
    /** An id to pass-through to the underlying Element of this Component */
    id?: string
}

/** Type used to represent that children are accepted by a Component */
export type ChildrenAttr = {
    /** A ServerVNode to place as children of this Component */
    children?: ServerVNode
}

/** Type used to represent pass-through style controls by a Component to an underlying Element */
export type StylePassthroughAttrs = {
    /** A string of CSS class names to pass-through to the underlying Element of this Component */
    class?: string
    /** CSS styles to pass-through to the underlying Element of this Component */
    style?: StyleAttrType
}

/** Basic primitives that are renderable directly */
export type BasicTypes = string | bigint | number | boolean

/** Type used to represent that no Attrs are accepted for a Component */
export type EmptyAttrs = Record<string | number | symbol, never>

/** Text encoder for convertine strings to Uint8 */
const encoder = new TextEncoder()

/** Set of special characters that need escaping in HTML text */
const encodedHtmlEntities = /["&<]/

/** Regex of special characters that need escaping in HTML text */
const encodedHtmlRegex = /["&<]/g

/** Replace special HTML characters with HTML entities */
function escapeHtmlText(str: string): string {
	if (str.length === 0 || encodedHtmlEntities.test(str) === false) {
        return str
    }
    return str.replace(encodedHtmlRegex, function(match: string): string {
		if (match === '"') {
			return '&quot;'
        } else if (match === '&') {
			return '&amp;'
        }
		return '&lt;'
    })
}

/** Sequences that end a `<script>` early (`</script`), or change how the rest of it is parsed (`<!--`) */
const scriptEndRegex = /<(\/script|!--)/gi

/**
 * Make text safe as the contents of a `<script>`
 * 
 * Browsers do not decode character references in a `<script>`, so its text is written as is, except
 * that the `<` of each `</script` and `<!--` is written as `\u003c`, which reads the same inside the
 * JavaScript strings, template literals, regular expressions, and JSON where those sequences can occur
 */
function escapeScriptText(str: string): string {
    return str.replace(scriptEndRegex, "\\u003c$1")
}

/** Sequences that end a `<style>` early */
const styleEndRegex = /<\/(style)/gi

/**
 * Make text safe as the contents of a `<style>`
 * 
 * Browsers do not decode character references in a `<style>`, so its text is written as is, except
 * that each `</style` is written as `<\/style`, which reads the same inside CSS strings and comments
 */
function escapeStyleText(str: string): string {
    return str.replace(styleEndRegex, "<\\/$1")
}

/** Log that an element, or an AsyncRenderObject's output, was skipped because it was placed in a `<script>` or `<style>` */
function skipInRawText(node: unknown): void {
    console.error("velossr: an element cannot be rendered inside a <script> or <style>, skipping it", node)
}

/** Set of special characters that need escaping in quoted HTML Attribute values */
const encodedHtmlAttrValueEntities = /["&]/

/** Regex of special characters that need escaping in quoted HTML Attribute values */
const encodedHtmlAttrValueRegex = /["&]/g

/**
 * Replace special characters needed in quoted HTML Attribute values with HTML entities
 *
 * `&` is escaped since browsers decode character references in attribute values
 */
function escapeHtmlAttrValueText(str: string): string {
	if (str.length === 0 || encodedHtmlAttrValueEntities.test(str) === false) {
        return str
    }
    return str.replace(encodedHtmlAttrValueRegex, function(match: string): string {
		if (match === '"') {
			return '&quot;'
        }
		return '&amp;'
    })
}

/** Set of special characters that need escaping in HTML Attribute name */
const invalidHtmlAttrNameChars = /[^-_:\.a-zA-Z0-9]/
/** Set of special characters that need escaping in HTML Attribute name */
const invalidHtmlAttrNameCharsGlobal = /[^-_:\.a-zA-Z0-9]/g

/** Remove invalid characters from HTML Attribute names */
function cleanHtmlAttrNameText(str: string): string {
	if (str.length === 0 || invalidHtmlAttrNameChars.test(str) === false) {
        return str
    }
    return str.replace(invalidHtmlAttrNameCharsGlobal, '')
}

function attributeKeyConstructor([key, value]: [string, string]) {
    if (value == "") {
        return ` ${cleanHtmlAttrNameText(key)}`
    }
    return ` ${cleanHtmlAttrNameText(key)}="${escapeHtmlAttrValueText(value)}"`
}

/**
 * A RenderedVNodeElement that will resolve async
 */
export class AsyncRenderedVNodeElement {
    /** The underlying Promise that this node depends on */
    promise: Promise<RenderedVDOM>
    /** If the Promise has resolved then the resulting RenderedVNode is captured here */
    result?: RenderedVNode = undefined
    /** Create a new AsyncRenderedVNodeElement */
    constructor(promise: Promise<RenderedVDOM>) {
        this.promise = promise
        promise.then(result => {
            this.result = result.node
        })
    }
}

/**
 * Text from a Component's output that has not been escaped yet
 * 
 * Created by velossr, and escaped once where it is written: as HTML text, or as the contents
 * of a `<script>` or `<style>`
 */
export class ComponentText {
    /** The unescaped text */
    text: string
    /** Create a new ComponentText */
    constructor(text: string) {
        this.text = text
    }
}

/** Mark the strings in a Component's output, including those in Arrays (such as a fragment), to be escaped where they are written */
function markComponentOutput(node: ServerVNode): ServerVNode {
    if (typeof node === "string") {
        return new ComponentText(node)
    } else if (node instanceof Array) {
        return node.map(markComponentOutput)
    }
    return node
}

/**
 * Either Bytes that are ready to append into a Response or an AsyncNode to await
 * to then get Bytes instead
 */
export type RenderedVNodeElement = Uint8Array | AsyncRenderedVNodeElement

/** Rendered VNodes that are ready for processing into a Response */
export type RenderedVNode = RenderedVNodeElement | RenderedVNode[]

/**
 * Where a `<script>` or `<style>` element's nonce goes, filled in as it renders: ` nonce="..."` from
 * the render context's `csp_nonce`, or nothing. Kept as a slot so a page prepared once still gets
 * each request's own nonce.
 */
export class NonceSlot {}
const NONCE_SLOT = new NonceSlot()

/** A nonce as CSP writes one (base64 or base64url), so nothing else is ever written into the tag */
const NONCE_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/

function nonceAttribute(context: any): string {
    const nonce = context?.csp_nonce
    return typeof nonce === "string" && NONCE_PATTERN.test(nonce) ? ` nonce="${nonce}"` : ""
}

/** A ServerVNode that has been compacted and prepared for rendering */
export type PreparedServerVNodeElement = DynamicVNodeElement | AsyncRenderedVNodeElement | Uint8Array | NonceSlot

/** A ServerVNode that has been compacted and prepared for rendering */
export type PreparedServerVNode = PreparedServerVNodeElement[]

/** An individual element as part of a ServerVNode */
export type ServerVNodeElement = HTMLElement | SafeText | ComponentText | DynamicVNodeElement | AsyncRenderedVNodeElement | BasicTypes | null | undefined

/** Virtual Node for use in SSR */
export type ServerVNode = ServerVNodeElement | ServerVNode[]

/**
 * Prepare a ServerVNode for rendering, the output will be compacted and a flat array.
 * 
 * This will call `prepareVNodeForRendering()` with a prepended `<!DOCTYPE html>` to
 * create a valid html document.
 */
export function prepareHTMLVNodeForRendering(node: ServerVNode): PreparedServerVNode {
    return prepareVNodeForRendering(["<!DOCTYPE html>", node])
}

/**
 * Prepare a ServerVNode for rendering, the output will be compacted and a flat array.
 */
export function prepareVNodeForRendering(node: ServerVNode): PreparedServerVNode {
    const flatNodes: (ServerVNodeElement | PreparedServerVNodeElement)[] = []
    flattenArray(flatNodes, node)
    const output: PreparedServerVNode = []
    let nextString: string = ""
    let index = 0
    let cont = true
    while(cont) {
        const node = flatNodes[index]
        if (typeof node === 'string') {
            nextString += node
        } else if (typeof node === 'bigint') {
            nextString += node
        } else if (typeof node === 'number') {
            nextString += node
        } else if (typeof node === 'boolean') {
            // false renders nothing, so that {condition && <div/>} works as it does in Velotype
            if (node) {
                nextString += node
            }
        } else if (node instanceof SafeText) {
            nextString += node.text
        } else if (node instanceof ComponentText) {
            nextString += escapeHtmlText(node.text)
        } else if (node instanceof DynamicVNodeElement || node instanceof Uint8Array || node instanceof NonceSlot) {
            if (nextString != "") {
                output.push(encoder.encode(nextString))
                nextString = ""
            }
            output.push(node)
        } else if (node instanceof HTMLElement) {
            if (nextString != "") {
                output.push(encoder.encode((nextString)))
                nextString = ""
            }
            flatNodes.splice(index, 1, ...node.prepareElement())
            index--
        }
        index++
        if (index >= flatNodes.length) {
            cont = false
        }
    }
    if (nextString != "") {
        output.push(encoder.encode(nextString))
    }
    return output
}

/**
 * Transforms VNodes (either prepared or raw) into RenderedVDOM
 */
export function renderServerVNode(node: ServerVNode | PreparedServerVNode, request: Request, context: any): RenderedVDOM {
    return renderServerVNodeIn(node, request, context, escapeHtmlText)
}

/**
 * Transforms VNodes into RenderedVDOM, escaping Component text with escapeText (the escaping of
 * where the VNodes are written)
 */
function renderServerVNodeIn(node: ServerVNode | PreparedServerVNode, request: Request, context: any, escapeText: (str: string) => string): RenderedVDOM {
    const inRawText = escapeText !== escapeHtmlText
    const flatNodes: (ServerVNodeElement | PreparedServerVNodeElement)[] = []
    flattenArray(flatNodes, node)
    const output: RenderedVNode[] = []
    let index = 0
    let cont = true
    while(cont) {
        const node = flatNodes[index]
        if (typeof node === 'string') {
            output.push(encoder.encode(node))
        } else if (node instanceof ComponentText) {
            output.push(encoder.encode(escapeText(node.text)))
        } else if (node instanceof DynamicVNodeElement) {
            // A Component in a Component's output inside a <script> or <style> is escaped the same way,
            // otherwise it keeps the escaping set where it was placed
            if (inRawText) {
                node.escapeText = escapeText
            }
            output.push(new AsyncRenderedVNodeElement(node.render(request, context)))
        } else if (node instanceof HTMLElement) {
            if (inRawText) {
                skipInRawText(node)
            } else {
                flatNodes.splice(index, 1, ...node.prepareElement())
                index--
            }
        } else if (node instanceof SafeText) {
            output.push(encoder.encode(node.text))
        } else if (node instanceof NonceSlot) {
            const attribute = nonceAttribute(context)
            if (attribute) {output.push(encoder.encode(attribute))}
        } else if (node instanceof AsyncRenderedVNodeElement && inRawText) {
            skipInRawText(node)
        } else if (node instanceof AsyncRenderedVNodeElement || node instanceof Uint8Array) {
            output.push(node)
        } else if (node !== null && node !== undefined && node !== false) {
            output.push(encoder.encode(String(node)))
        }
        index++
        if (index >= flatNodes.length) {
            cont = false
        }
    }
    return new RenderedVDOM(output)
}

/**
 * A Dynamic VNode that requires a Request and Context in order to render
 */
export class DynamicVNodeElement {
    /** A link to the referenced Component */
    component: DynamicServerComponent<any>
    /** The attrs for this VNode */
    attrs: Readonly<any>
    /** The children for this VNode */
    children: Readonly<any[]>
    /** How the text in this Component's output is escaped, set by velossr from where the Component is placed */
    escapeText: (str: string) => string = escapeHtmlText
    /** Create a new DynamicVNodeElement */
    constructor(component: DynamicServerComponent<any>, attrs: Readonly<any>, children: Readonly<any[]>) {
        this.component = component
        this.attrs = attrs
        this.children = children
    }
    /** Render this VNodeElement with the given Request and Context */
    async render(request: Request, context: any): Promise<RenderedVDOM> {
        try {
            const ret = this.component.render(this.attrs, this.children, request, context)
            if (ret instanceof Promise) {
                return renderServerVNodeIn(markComponentOutput(await ret), request, context, this.escapeText)
            } else {
                return renderServerVNodeIn(markComponentOutput(ret), request, context, this.escapeText)
            }
        } catch (reason: any) {
            return renderServerVNodeIn(markComponentOutput(this.component.onFail(reason, this.attrs, this.children, request, context)), request, context, this.escapeText)
        }
    }
}

/**
 * Take a recursive array type and flatten it down into a single flat array
 * 
 * For example:
 * 
 * ```
 * const x = [ [1, 2] , [[3]] , 4]
 * const y = []
 * flattenArray(y, x)
 * ```
 * then `y` will equal `[1,2,3,4]`
 */
function flattenArray<T>(output: T[], node: any) {
    if (node instanceof Array) {
        for (const element of node) {
            if (element instanceof Array) {
                flattenArray(output, element)
            } else {
                output.push(element)
            }
        }
    } else {
        output.push(node)
    }
}

/**
 * Stitch up an array of Uint8Array into a single Uint8Array
 */
function concatenateUint8Arrays(uint8arrays: Uint8Array[]) {
    const totalLength = uint8arrays.reduce(function(sum, arr) {return sum + arr.length}, 0)
    const result = new Uint8Array(totalLength)
    let offset = 0
    for (const arr of uint8arrays) {
        result.set(arr, offset)
        offset += arr.length
    }
    return result
}

/**
 * Stitch up an array of Uint8Array into a single ArrayBuffer
 */
function concatenateUint8ArraysToArrayBuffer(uint8arrays: Uint8Array[]) {
    const totalLength = uint8arrays.reduce(function(sum, arr) {return sum + arr.length}, 0)
    const arrayBuffer = new ArrayBuffer(totalLength)
    const result = new Uint8Array(arrayBuffer)
    let offset = 0
    for (const arr of uint8arrays) {
        result.set(arr, offset)
        offset += arr.length
    }
    return arrayBuffer
}

/**
 * A rendered RenderedVNode with a set of methods to convert into other formats
 */
export class RenderedVDOM {
    /** The RenderedVNode this VDOM wraps */
    node: RenderedVNode
    /** Create a new RenderedVDOM */
    constructor(nodes: RenderedVNode) {
        this.node = nodes
    }

    /**
     * Convert into a Uint8Array[]
     * 
     * Used for creating a `Response()` that returns all at once
     */
    async #toUint8ArrayArray(): Promise<Uint8Array[]> {
        const flatNodes: RenderedVNodeElement[] = []
        flattenArray(flatNodes, this.node)
        const bytes: Uint8Array[] = []
        let index = 0
        let cont = true
        while(cont) {
            const node = flatNodes[index]
            if (node instanceof AsyncRenderedVNodeElement) {
                try {
                    const res = (await node.promise).node
                    if (res instanceof Array) {
                        const flatRes: RenderedVNodeElement[] = []
                        flattenArray(flatRes, res)
                        flatNodes.splice(index, 1, ...flatRes)
                    } else {
                        flatNodes[index] = res
                    }
                } catch (error: any) {
                    console.error("Error during rendering, skipping node", node, error)
                }
                index--
            } else {
                bytes.push(node)
            }
            index++
            if (index >= flatNodes.length) {
                cont = false
            }
        }
        return bytes
    }

    /**
     * Convert into a single Uint8Array
     */
    async toUint8Array(): Promise<Uint8Array> {
        return concatenateUint8Arrays(await this.#toUint8ArrayArray())
    }
    /**
     * Convert into an ArrayBuffer
     * 
     * Used for creating a `Response()` that returns all at once
     */
    async toArrayBuffer(): Promise<ArrayBuffer> {
        return concatenateUint8ArraysToArrayBuffer(await this.#toUint8ArrayArray())
    }
    /**
     * Convert into a ReadableStream
     * 
     * Used for creating a `Response()` that streams the response back to the client
     */
    toReadableStream(): ReadableStream {
        const flatNodes: RenderedVNodeElement[] = []
        flattenArray(flatNodes, this.node)
        let index = 0
        return new ReadableStream({
            cancel: (reason) => {
                console.error("ReadableStream failure", reason)
            },
            pull: (controller) => {
                let cont = true
                while(cont) {
                    const node = flatNodes[index]
                    if (node instanceof AsyncRenderedVNodeElement) {
                        if (node.result) {
                            if (node.result instanceof Array) {
                                const flatRes: RenderedVNodeElement[] = []
                                flattenArray(flatRes, node.result)
                                flatNodes.splice(index, 1, ...flatRes)
                            } else {
                                flatNodes[index] = node.result
                            }
                            continue
                        } else {
                            return new Promise(resolve => {
                                node.promise.finally(()=>{
                                    resolve()
                                })
                            })
                        }
                    } else {
                        controller.enqueue(node)
                        index++
                        if (index >= flatNodes.length) {
                            cont = false
                        }
                    }
                }
                controller.close()
            }
        }, {
            highWaterMark: 10
        })
    }
}

/**
 * A VelotypeSSR Component that can be used in .tsx files to render HTML Components.
 */
export type StaticServerComponent<AttrsType> = (attrs: Readonly<AttrsType>, children: ServerVNode[]) => ServerVNode | null | undefined

/**
 * A Dynamic Component that needs the specific `request` and `context` in order
 * to render a `Response` to the client
 */
export abstract class DynamicServerComponent<AttrsType> {
    /** The attrs for this Component */
    attrs: Readonly<AttrsType>
    /** The children for this Component */
    children: Readonly<ServerVNode[]>
    /**
     * Create a new DynamicServerComponent
     * 
     * Should not need to be called directly
     */
    constructor(attrs: Readonly<AttrsType>, children: Readonly<ServerVNode[]>) {
        this.attrs = attrs
        this.children = children
    }
    /**
     * Render this Component given a set of attrs, children, as well as a request and context
     * 
     * May return sync or async
     */
    abstract render(attrs: Readonly<AttrsType>, children: Readonly<ServerVNode[]>, request: Request, context: any): ServerVNode | Promise<ServerVNode>
    /**
     * In the case that `render()` returns async and fails, then this `onFail()` function
     * is called with the `reason` from the failed Promise
     * 
     * The default behavior will resolve in the Component not rendering anything, though can be
     * overridden to display a relevant error message to the user.
     */
    onFail(reason: Readonly<any>, _attrs: Readonly<AttrsType>, _children: Readonly<ServerVNode[]>, _request: Request, _context: any): ServerVNode {
        console.error("DynamicServerComponent rendering failed", reason)
        return null
    }
}
/**
 * A RenderObject that resolves asynchronously and can be rendered into
 * multiple locations in the VDOM
 */
export class AsyncRenderObject<DataType> {
    /** The Promise this Async object is waiting on */
    promise: Promise<DataType>
    /** The Request used in this render pass */
    request: Request
    /** The Context used in this render pass */
    context: any
    /** A default onFail function used for all cases where `render()` is called on this RenderObject */
    defaultOnFail: (reason: Readonly<any>, request: Request, context: any) => ServerVNode
    /** Create a new AsyncRenderObject */
    constructor(promise: Promise<DataType>, request: Request, context: any, defaultOnFail?: (reason: Readonly<any>, request: Request, context: any) => ServerVNode) {
        this.promise = promise
        this.request = request
        this.context = context
        if (defaultOnFail) {
            this.defaultOnFail = defaultOnFail
        } else {
            this.defaultOnFail = function(reason: Readonly<any>, _request: Request, _context: any): ServerVNode {
                console.error("AsyncRenderObject rendering failed", reason)
                return null
            }
        }
    }
    /**
     * Render this AsyncRenderObject into a VNode with the given `renderFunction()`
     * when the AsyncRenderObject's Promise resolves
     */
    render(renderFunction: (data: DataType) => Promise<ServerVNode>, onFail?: (reason: Readonly<any>, request: Request, context: any) => ServerVNode): AsyncRenderedVNodeElement {
        return new AsyncRenderedVNodeElement((async () => {
            try {
                const data = await this.promise
                return renderServerVNode(markComponentOutput(await renderFunction(data)), this.request, this.context)
            } catch (reason: any) {
                if (onFail) {
                    return renderServerVNode(markComponentOutput(onFail(reason, this.request, this.context)), this.request, this.context)
                } else {
                    return renderServerVNode(markComponentOutput(this.defaultOnFail(reason, this.request, this.context)), this.request, this.context)
                }
            }
        })())
    }
}

/**
 * The hyphen-case name of a CSS property, as written in a style attribute
 *
 * Custom properties are case-sensitive, so they are used as-is, and webkitLineClamp is -webkit-line-clamp
 */
const cssPropertyName = function(name: string) {
    if (name.startsWith("--")) {
        return name
    }
    const hyphenName = name.replace(/[A-Z]/g, function(char) {return "-"+char.toLowerCase()})
    return hyphenName.startsWith("webkit-") ? "-" + hyphenName : hyphenName
}

/**
 * The Set of Void Elements in HTML (aka the set of elements that do not
 * have a closing `</tag>`)
 * 
 * For example `<span><input></span>` is correct HTML and `<span><input></input></span>` is incorrect
 * 
 * Browsers will ignore a closing tag if present on Void Elements
 * 
 * Reference: https://developer.mozilla.org/en-US/docs/Glossary/Void_element
 */
const voidTags = new Set<string>()
voidTags.add("area")
voidTags.add("base")
voidTags.add("br")
voidTags.add("col")
voidTags.add("embed")
voidTags.add("hr")
voidTags.add("img")
voidTags.add("input")
voidTags.add("link")
voidTags.add("meta")
// param is deprecated
voidTags.add("source")
voidTags.add("track")
voidTags.add("wbr")

/**
 * A Server-side representation of an HTMLElement
 */
export class HTMLElement {
    /** The tag for this HTMLElement */
    tag: string
    /** The attrs for this HTMLElement */
    attrs: Readonly<any>
    /** The children for this HTMLElement */
    children: Readonly<ServerVNode[]>
    /** Create a new HTMLElement */
    constructor(tag: string, attrs: Readonly<any>, children: Readonly<ServerVNode[]>) {
        this.tag = tag
        this.attrs = attrs
        this.children = children
    }
    /**
     * Prepare this HTMLElement for rendering
     */
    prepareElement(): PreparedServerVNode {
        const attributes: Map<string,string> = new Map<string,string>()
        for (const [name, value] of Object.entries(this.attrs || {})) {
            if (name.startsWith('on')) {
                //do nothing, can't use event listeners server-side
                console.error("WARN, attempt to attach event listener when SSR rendering", this.tag, this.attrs)
                // TODO: Revisit the idea of allowing inline javascript function attributes
                /// deno-lint-ignore ban-types
                //element.setAttribute(name,`(${(value as Function).toString().replaceAll('"','&quot;')})(...arguments);`)
            } else {
                // Special handling for style object
                if (name == "style" && value instanceof Object) {
                    // Special handling for style object
                    const styleAttributes = []
                    for (const key of Object.keys(value)) {
                        const keyValue = value[key as keyof typeof value]
                        // A null or undefined value sets no declaration
                        if (keyValue != null) {
                            styleAttributes.push(cssPropertyName(key)+":"+keyValue)
                        }
                    }
                    const styleValue = styleAttributes.join(";")
                    attributes.set(name, styleValue)
                } else if (typeof value == "boolean") {
                    if (name.startsWith("aria-") || name.startsWith("data-")) {
                        // aria- and data- attributes take the words true and false
                        attributes.set(name, String(value))
                    } else if (value) {
                        // Boolean true gets set to empty string, boolean false does not get set
                        attributes.set(name,"")
                    }
                } else if (typeof value == "function") {
                    // A function has no attribute form
                } else if (value != null) {
                    // Every other value is set, including "" (alt="" marks an image as decorative) and 0
                    attributes.set(name, String(value))
                }
            }
        }
        if (voidTags.has(this.tag)) {
            return [encoder.encode(`<${this.tag}${Array.from(attributes.entries()).map(attributeKeyConstructor).join("")}>`)]
        } else if (this.tag == "style" || this.tag == "script") {
            const escapedChildren: PreparedServerVNode = []
            escapeChildren(escapedChildren, this.children, this.tag == "script" ? escapeScriptText : escapeStyleText)
            // The render context's CSP nonce, unless the element names its own
            const opening = `<${this.tag}${Array.from(attributes.entries()).map(attributeKeyConstructor).join("")}`
            const output: PreparedServerVNode = attributes.has("nonce") ? [encoder.encode(`${opening}>`)] : [encoder.encode(opening), NONCE_SLOT, encoder.encode(">")]
            for (const child of escapedChildren) {
                output.push(child)
            }
            output.push(encoder.encode(`</${this.tag}>`))
            return output
        } else {
            const escapedChildren: PreparedServerVNode = []
            escapeChildren(escapedChildren, this.children)
            const output: PreparedServerVNode = [encoder.encode(`<${this.tag}${Array.from(attributes.entries()).map(attributeKeyConstructor).join("")}>`)]
            for (const child of escapedChildren) {
                output.push(child)
            }
            output.push(encoder.encode(`</${this.tag}>`))
            return output
        }
    }
}

/**
 * Represent a raw string literal that is not escaped - velossr's raw-HTML escape hatch, the
 * equivalent of `dangerouslySetInnerHTML` / `innerHTML` / unescaped output in other frameworks.
 * The default escaping will handle the vast majority of cases properly, however HTML / CSS / SVG /
 * JS escaping is complex and syntax parsing dependent. This class can be used to manage complex
 * scenarios, however should be used carefully.
 *
 * Its text is written exactly as given wherever it is placed - as a child, as a Component's
 * output, and inside a `<script>` or `<style>` (where it skips their escaping too).
 *
 * ```tsx
 * <a href="/">{new SafeText(LOGO_SVG)}Home</a>
 * ```
 *
 * Typical uses: markup built in a plain `.ts` module (which cannot contain velossr TSX) for pages
 * to place, inline SVG kept as strings, a prerendered HTML fragment.
 *
 * Use with caution, only when input text is known to be safe: escape any outside value yourself
 * before building the string, and never pass request or user data through it unescaped.
 */
export class SafeText {
    text: string
    constructor(text: string) {
        this.text = text
    }
}

/**
 * Process a set of VNodes and escape each string and Component text with escapeText (HTML text by
 * default, or the rules for the contents of a `<script>` or `<style>`)
 */
function escapeChildren(escapedChildren: PreparedServerVNode, children: Readonly<ServerVNode[]>, escapeText: (str: string) => string = escapeHtmlText) {
    const inRawText = escapeText !== escapeHtmlText
    for (const child of children) {
        if (child instanceof Array) {
            escapeChildren(escapedChildren, child, escapeText)
        } else if (child instanceof SafeText) {
            escapedChildren.push(encoder.encode(child.text))
        } else if (child instanceof ComponentText) {
            escapedChildren.push(encoder.encode(escapeText(child.text)))
        } else if (child instanceof HTMLElement) {
            if (inRawText) {
                skipInRawText(child)
            } else {
                escapedChildren.push(...child.prepareElement())
            }
        } else if (typeof child === "string") {
            escapedChildren.push(encoder.encode(escapeText(child)))
        } else if (child instanceof DynamicVNodeElement) {
            child.escapeText = escapeText
            escapedChildren.push(child)
        } else if (child instanceof AsyncRenderedVNodeElement) {
            if (inRawText) {
                skipInRawText(child)
            } else {
                escapedChildren.push(child)
            }
        } else if (child !== null && child !== undefined && child !== false) {
            escapedChildren.push(encoder.encode(String(child)))
        }
    }
}

/**
 * Create an element with a tag, set it's attributes using attrs, then append children
 * 
 * ```tsx
 * <tag attrOne={} attrTwo={}>{children}</tag>
 * ```
 */
export function createElement(tag: any, attrs: Readonly<any>, ...children: Readonly<ServerVNode[]>): ServerVNode {
    const notNullAttrs = attrs || {}
    if (tag?.prototype instanceof SafeText) {
        return new SafeText(attrs.text)
    } else if (tag?.prototype instanceof DynamicServerComponent) {
        // Create DynamicVNodeElement for resolution later
        return new DynamicVNodeElement(new tag(notNullAttrs, children), notNullAttrs, children)
    } else if (typeof tag === 'function') {
        // Render Function component now, its text is escaped where it is written
        return markComponentOutput(tag(notNullAttrs, children))
    } else if (typeof tag === 'string') {
        // Inline HTML Element
        return new HTMLElement(tag, attrs, children)
    }
    console.error('Invalid tag', tag, notNullAttrs, children)
    return null
}

/**
 * Create an fragment \<></> (which just propagates an array of children[])
 */
export function createFragment(_attrs: any, ...children: ServerVNode[]): ServerVNode {
    return children
}
