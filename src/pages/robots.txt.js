export function GET({url}) { return new Response('User-agent: *\nAllow: /$\nDisallow: /api/\nSitemap: '+url.origin+'/sitemap.xml\n', {headers:{'Content-Type':'text/plain; charset=utf-8'}}); }
