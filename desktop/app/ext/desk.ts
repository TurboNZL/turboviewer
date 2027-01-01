/** The new viewer's script in youtube.com's isolated world. It goes before host.js in the manifest, so the old viewer knows to stand aside. */
import './host.js';
import './acts.ts';
