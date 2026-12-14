import { createTransport, SendMailOptions, Transporter } from 'nodemailer';
import { MailComponent } from "./mail-component";

export type MailContent = {
	subject: string;
	text: string;
	html: string;
}

export type Mail = {
	recipients: string[];
} & MailContent;

export type MailAddress = string | {
	name: string;
	address: string;
}

export type MailAddressList = MailAddress | MailAddress[];

export type MailRecipients = MailAddressList | {
	to?: MailAddressList;
	cc?: MailAddressList;
	bcc?: MailAddressList;
}

type DKIM = {
	domainName: string,
	keySelector: string,
	privateKey: string
};

type SendRetryOptions = {
	intervalSeconds: number;
	maxRetries: number;
};

export class Mailer {
	private transporter: Transporter;

	private replyTo?: MailAddress;
	private dkim?: DKIM;
	private sendRetryOptions?: SendRetryOptions;

	constructor(
		private sender: MailAddress,
		configuration: object
	) {
		this.transporter = createTransport(configuration);
	}

	setReplyTo(address: MailAddress) {
		this.replyTo = address;

		return this;
	}

	addDKIM(domain: string, privateKey: string, keySelector: string = 'default') {
		this.dkim = {
			domainName: domain,
			privateKey,
			keySelector
		};

		return this;
	}

	enableSendRetry(intervalSeconds: number, maxRetries: number) {
		this.sendRetryOptions = {
			intervalSeconds,
			maxRetries,
		};

		return this;
	}

	async send(recipients: MailRecipients, component: MailComponent) {
		await component.load();

		const rendered = component.render();

		// a plain address (or list of addresses) is sent to directly, an object can contain cc and bcc
		const { to, cc, bcc } = typeof recipients == 'string' || Array.isArray(recipients) || 'address' in recipients
			? { to: recipients, cc: undefined, bcc: undefined }
			: recipients;

		const options: SendMailOptions = {
			from: this.sender,
			replyTo: this.replyTo,
			to,
			cc,
			bcc,
			subject: component.subject,
			text: rendered.textContent,
			html: rendered.outerHTML,
		};

		if (this.dkim) {
			options.dkim = this.dkim;
		}

		const { intervalSeconds, maxRetries } = this.sendRetryOptions ?? { intervalSeconds: 0, maxRetries: 1 };

		// attempts run one after another, a new attempt only starts once the previous one failed
		for (let attempt = 1; ; attempt++) {
			try {
				await this.transporter.sendMail(options);

				return;
			} catch (error) {
				if (attempt >= maxRetries) {
					throw error;
				}

				await new Promise(resolve => setTimeout(resolve, intervalSeconds * 1000));
			}
		}
	}
}
