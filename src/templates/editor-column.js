export const editorPortrait = "/assets/editor-portrait-stage.jpg";
export const editorName = "Andrei Deinichenko";
const editorEmail = "indexmod.press@outlook.com";

export default function editorColumnTemplate() {
  return `<article class="editor-column" aria-labelledby="editor-column-title">
  <style>
    .editor-column {font-family:Georgia,"Times New Roman",serif;}
    .editor-column h1 {font-size:clamp(2rem, 6vw, 3.75rem);line-height:1.04;margin:0 0 .45rem;}
    .editor-column .editor-byline {font-size:clamp(1rem, 2.8vw, 1.25rem);color:#545454;margin:0 0 1.5rem;}
    .editor-column figure {margin:0 0 1.75rem;}
    .editor-column figure img {display:block;width:100%;height:auto;}
    .editor-column figcaption {color:#545454;font-size:.875rem;line-height:1.4;margin-top:.5rem;}
    .editor-column .editor-letter {max-width:62ch;font-size:clamp(1.0625rem, 2.4vw, 1.25rem);line-height:1.6;}
    .editor-column .editor-contact {overflow-wrap:anywhere;}
  </style>
  <h1 id="editor-column-title">From the Editor</h1>
  <p class="editor-byline">${editorName} · Editor-in-Chief</p>
  <figure>
    <img src="${editorPortrait}" alt="Andrei Deinichenko in a black T-shirt against a blue background" width="1440" height="810" fetchpriority="high">
    <figcaption>AI-generated portrait based on photographs of the editor.</figcaption>
  </figure>
  <div class="editor-letter">
    <p>I started Indexmod to keep track of the people, places and ideas that shape fashion and art. A designer, a gallery or a fashion week might be well known in one city and barely documented outside it. I want readers to be able to follow those stories across places and languages without losing sight of where they began.</p>
    <p>I also want Indexmod to be easy to correct. If you recognise a name we have misspelled, know when an exhibition actually opened, or can point us to a better source, you can edit the entry yourself. One small, well-sourced correction is a good place to start.</p>
    <p>If there is a story we are missing, write to me.</p>
    <p class="editor-contact"><a href="mailto:${editorEmail}">${editorEmail}</a></p>
  </div>
</article>`;
}
