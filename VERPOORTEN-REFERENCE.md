# Verpoorten in the Viṃśikā Reader

Jean-Marie Verpoorten, *Répertoire des termes sanskrits des Écoles philosophiques indiennes. Sanskrit – Français – Anglais*. Université de Strasbourg, 2025. Publications de l’Institut d’histoire des religions, hors-série 1. Digital ISBN 978-2-494259-55-3.

- [Complete publisher PDF](https://histoire.unistra.fr/websites/histoire/Departements_instituts/histoire-religions/Publications_PDF/PIHR_HS1_2025_Verpoorten.pdf)
- [Publisher’s publication record](https://histoire.unistra.fr/faculte/departements-et-instituts/departement-dhistoire/institut-dhistoire-des-religions/publications-de-linstitut-dhistoire-des-religions/)
- [Publisher’s reuse terms](https://histoire.unistra.fr/mentions-legales/)

Choose **Dictionary** in the Reader toolbar, use **Analysis → Lexicon → Open dictionary**, or click a Sanskrit token and choose its Verpoorten entry. You can browse the edition in print order and search headwords, French and English definitions, and references. Each entry shows its printed page or range. The controls also accept Sanskrit in Devanagari and Latin text without diacritics.

The layout importer reads the entire dictionary section, PDF pages 44–756. It yields 8,708 printed headword records, including forms and cross-references. This is a count of printed heading blocks in the PDF, distinct from the lexeme count in the publisher’s description. The importer preserves the two-column reading order, page and column continuations, school labels, definition wording and references from the PDF text layer. It displays plain text and retains the source link for typography and checking.

## Load the edition

To use an existing copy on the shell, open the dictionary and choose **Import publisher PDF**. The browser keeps the imported entries in IndexedDB on that site and restores them on future visits. This is separate from your Reader drafts, corpus and account.

To configure a shell instance to load the edition automatically, set the HTML root element’s `data-verpoorten-source` attribute to the full publisher-edition PDF at a same-origin path you are authorized to serve. The parser validates the edition checksum before importing it. The archive contains the shell integration and the importer. The publisher’s PDF and extracted entries are outside the archive.

For a private preview of the same shell, run `python scripts/preview_verpoorten.py path/to/the/publisher.pdf` from the complete site. Open `http://127.0.0.1:8768/` and choose **Open dictionary**. This preview listens on loopback and uses local draft mode.
