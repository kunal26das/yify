export interface JsonLdScriptProps {
  json: string | null;
}

export function JsonLdScript({json}: JsonLdScriptProps) {
  if (json === null || json.length === 0) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{__html: json.replace(/</g, '\\u003c')}}/>;
}
