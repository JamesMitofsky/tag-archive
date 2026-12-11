/**
 * The Cloud Keeper's Code: what an admin promises in keeping the archive,
 * shown at /keeper/settings/code.
 *
 * It lives on the server, not in the page component, because the page is for
 * admins alone. Text written into a component is compiled into a JavaScript
 * chunk that any keeper could fetch, whatever the page's load decides; text
 * here reaches a browser only through that load, which only an admin passes,
 * and SvelteKit refuses to build any client code that imports from
 * #lib/server.
 */

export interface CodeArticle {
	title: string;
	body: string;
}

export interface KeeperCode {
	preamble: string;
	articles: CodeArticle[];
}

export const KEEPER_CODE: KeeperCode = {
	preamble:
		'An admin holds every key the archive has: to its artefacts, to the garden’s events, and to the accounts of everyone who keeps or listens. These are the promises that come with them.',
	articles: [
		{
			title: 'An artefact’s number is for life',
			body: 'The number is written on the object itself, so the archive never gives it to anything else. Correct an artefact’s record rather than deleting and adding it again, because the new entry would get a new number and leave the old one on the object.'
		},
		{
			title: 'Events keep the words they were published with',
			body: 'An event’s title and description are copied word for word from its page on ustreetcommunity.org. Its hosts and series are yours to judge, but the text stays exactly as the page has it, typos included, because the archive keeps what was published rather than someone’s reading of it.'
		},
		{
			title: 'Look before you approve',
			body: 'Approving a proposed artefact, image set or album puts it in front of the public, so check it against what it claims to be first. Proposed events are public already and wait in the queue only to be checked against their source page.'
		},
		{
			title: 'Photographs keep their secrets',
			body: 'Every original keeps the metadata its camera wrote, which can include where it was taken, and the archive publishes none of it except the day. Share the public copy rather than the original’s link, and don’t copy that metadata out of the archive.'
		},
		{
			title: 'The garden gives anonymously',
			body: 'The archive asks nothing about who sends a contribution from the garden, and it should stay that way. Take each gift as it comes, without going looking for who left it.'
		},
		{
			title: 'The smallest role that does the job',
			body: 'A contributor’s entries wait for review and a listener sees only what was chosen for them, which is usually all a person needs. Make someone an admin only when they will vet entries and manage accounts too.'
		},
		{
			title: 'Every key has an end date',
			body: 'An unlock key stops opening the archive on the date set for it. Give each one no longer than its holder needs, and end it early once they are done.'
		}
	]
};
