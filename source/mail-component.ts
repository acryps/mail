type MailNodeChild = string | number | boolean | null | undefined | MailNode | MailNodeChild[];

// elements without content or closing tag
const voidElements = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'];

// elements whose content is not html, so it must not be escaped
const rawTextElements = ['style', 'script'];

// elements which are not part of the plain text version
const ignoredTextElements = ['head', 'title', 'style', 'script', 'svg', 'button'];

// elements separated from their surroundings by an empty line in the plain text version
const blockElements = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'tr', 'blockquote', 'pre', 'table'];

// elements which end with a line break in the plain text version
const lineElements = ['div', 'br', 'hr'];

export const escapeHtml = (text: string) => text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const flatten = (children: MailNodeChild[]): (string | MailNode)[] => {
    const flattened: (string | MailNode)[] = [];

    for (const child of children) {
        if (Array.isArray(child)) {
            flattened.push(...flatten(child));
        } else if (child instanceof MailNode) {
            flattened.push(child);
        } else if (child !== null && child !== undefined && typeof child != 'boolean' && child !== '') {
            // allows conditional rendering, `condition && <p />` does not render `false`
            flattened.push(`${child}`);
        }
    }

    return flattened;
};

export class MailNode {
    private children: (string | MailNode)[];

    // set for nodes created with `MailNode.raw`
    private rawHtml?: string;

    constructor(
        private tagName: string,
        private attributes: Record<string, any> | null,
        children: MailNodeChild[]
    ) {
        this.children = flatten(children);
    }

    /**
     * html inserted as it is, without escaping, for example outlook conditional comments
     *
     * raw html is not part of the plain text version of the mail
     */
    static raw(html: string) {
        const node = new MailNode('', null, []);
        node.rawHtml = html;

        return node;
    }

    /**
     * plain text version of the mail
     */
    get textContent() {
        return this.text
            .split('\n')
            .map(line => line.replace(/[ \t]+/g, ' ').trim())
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    get outerHTML(): string {
        if (this.rawHtml !== undefined) {
            return this.rawHtml;
        }

        let parsedAttributes = '';

        if (this.attributes) {
            for (const key in this.attributes) {
                const value = this.attributes[key];

                if (value === null || value === undefined || value === false) {
                    continue;
                }

                parsedAttributes += value === true ? ` ${key}` : ` ${key}="${escapeHtml(`${value}`)}"`;
            }
        }

        const doctype = this.tagName == 'html' ? '<!DOCTYPE html>' : '';

        if (voidElements.includes(this.tagName)) {
            return `${doctype}<${this.tagName}${parsedAttributes}>`;
        }

        return `${doctype}<${this.tagName}${parsedAttributes}>${this.innerHTML}</${this.tagName}>`;
    }

    private get innerHTML() {
        let content = '';

        for (const child of this.children) {
            if (child instanceof MailNode) {
                content += child.outerHTML;
            } else {
                content += rawTextElements.includes(this.tagName) ? child : escapeHtml(child);
            }
        }

        return content;
    }

    // unformatted text, whitespace is collapsed by `textContent`
    private get text(): string {
        if (this.rawHtml !== undefined || ignoredTextElements.includes(this.tagName)) {
            return '';
        }

        // images are represented by their alternative text
        if (this.tagName == 'img') {
            return `${this.attributes?.alt ?? ''}`;
        }

        let content = '';

        for (const child of this.children) {
            if (child instanceof MailNode) {
                // lines and blocks never continue inline content before them
                if (child.startsOnNewLine && content && !content.endsWith('\n')) {
                    content += '\n';
                }

                content += child.text;
            } else {
                content += child;
            }
        }

        if (this.tagName == 'a') {
            content = this.linkText(content.trim());
        }

        if (blockElements.includes(this.tagName)) {
            return `\n${content.trim()}\n`;
        }

        if (lineElements.includes(this.tagName)) {
            return `${content.trim()}\n`;
        }

        return content;
    }

    private get startsOnNewLine() {
        return blockElements.includes(this.tagName) || lineElements.includes(this.tagName);
    }

    // the reader of the plain text version can't click links, so the target is added
    private linkText(label: string) {
        const href: string = `${this.attributes?.href ?? ''}`;
        let target: string | undefined;

        if (href.startsWith('http')) {
            target = href;
        } else if (href.startsWith('mailto:')) {
            target = href.replace('mailto:', '');
        }

        if (!target || label == target) {
            return label;
        }

        if (!label) {
            return target;
        }

        return `${label} (${target})`;
    }
}

export abstract class MailComponent {
    // override node creation
    static createElement(tagName: string, attributes: Record<string, any> | null, ...children: MailNodeChild[]) {
        return new MailNode(tagName, attributes, children);
    }

    async load(): Promise<void> {}

    abstract get subject(): string;
    abstract render(child?: MailComponent): MailNode;
}
