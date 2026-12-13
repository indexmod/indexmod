export default function articleTemplate(page) {

return `

<article>

<h1>
${page.title || page.slug || ""}
</h1>


<p class="contribution-note" data-map-contribution hidden>Something to add? <a data-map-edit href="/edit/${encodeURIComponent(page.slug || "")}">Edit this article</a>. No account needed.</p>

<div class="content">

${page.html || ""}

</div>


</article>

`;

}
