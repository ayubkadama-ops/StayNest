import json
import re
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

from django.conf import settings
from django.conf import settings
from django.http import Http404, HttpResponse, HttpResponsePermanentRedirect, JsonResponse, StreamingHttpResponse
from django.shortcuts import redirect, render
from django.views.decorators.csrf import csrf_exempt

PROPERTY_TYPES = (
    ('house', 'Homes'),
    ('apartment', 'Apartments'),
    ('land', 'Land'),
    ('hotel', 'Hotels'),
    ('commercial', 'Commercial'),
)
HOME_CATEGORIES = (
    {'value': 'house', 'label': 'Homes', 'caption': 'Comfort for your family', 'image': '/assets/makazi-category-home.webp'},
    {'value': 'apartment', 'label': 'Apartments', 'caption': 'Modern living, made easy', 'image': '/assets/makazi-category-apartment.webp'},
    {'value': 'land', 'label': 'Land', 'caption': 'Build your future', 'image': '/assets/makazi-category-land.webp'},
    {'value': 'hotel', 'label': 'Hotels', 'caption': 'Investment in hospitality', 'image': '/assets/makazi-category-hotel.webp'},
    {'value': 'commercial', 'label': 'Commercial', 'caption': 'Space for business', 'image': '/assets/makazi-category-commercial.webp'},
)
DISCOVERY_AMENITIES = (
    'Parking', 'Wi-Fi', 'Swimming pool', 'Air conditioning', 'Security',
    'Garden', 'Water connection', 'Electricity nearby',
)

def _seo_slug(value):
    normalized = unicodedata.normalize('NFD', str(value or ''))
    normalized = ''.join(character for character in normalized if not unicodedata.combining(character))
    return re.sub(r'-+$', '', re.sub(r'[^a-z0-9]+', '-', normalized.lower()).lstrip('-'))[:100]


def _listing_seo_path(listing):
    listing_id = int(listing.get('id', listing.get('listingId', listing.get('listing_id'))))
    slug = _seo_slug(listing.get('title')) or 'property'
    return f'/properties/{slug}-{listing_id}/'


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def _upstream_url(path):
    return f'{settings.API_UPSTREAM_URL.rstrip("/")}/{path.lstrip("/")}'


def _api_json(request, path):
    headers = {'Accept': 'application/json'}
    cookie = request.META.get('HTTP_COOKIE')
    if cookie:
        headers['Cookie'] = cookie
    try:
        with urlopen(Request(_upstream_url(path), headers=headers), timeout=8) as response:
            return json.loads(response.read().decode('utf-8'))
    except HTTPError as error:
        try:
            payload = json.loads(error.read().decode('utf-8'))
        except (ValueError, OSError):
            return {'error': 'The search request could not be completed.'}
        return payload if isinstance(payload, dict) else {'error': 'The search request could not be completed.'}
    except (URLError, TimeoutError, ValueError, OSError):
        return {}


def _render(request, page, **context):
    return render(request, 'marketplace/page.html', {
        'page': page,
        'property_types': PROPERTY_TYPES,
        'canonical_url': request.build_absolute_uri(request.path),
        'marketplace_url': settings.MARKETPLACE_URL,
        **context,
    })


def _listing_view_model(listing):
    amenities = listing.get('amenities') or ''
    listing['amenityList'] = amenities if isinstance(amenities, list) else [item.strip() for item in amenities.split(',') if item.strip()]
    if not listing.get('transactionType'):
        rental_mode = listing.get('rentalMode')
        listing['transactionType'] = (
            'rent' if listing.get('propertyType') in {'land', 'commercial'}
            else 'both' if rental_mode == 'both'
            else 'rent' if rental_mode == 'long_term'
            else 'stay'
        )
    listing.setdefault('propertyType', 'property')
    listing.setdefault('structureType', listing['propertyType'])
    listing.setdefault('bedrooms', 0)
    listing.setdefault('beds', listing['bedrooms'])
    listing.setdefault('bathrooms', 0)
    listing.setdefault('maxGuests', 0)
    listing.setdefault('privacyType', '')
    listing['seo_path'] = _listing_seo_path(listing)
    return listing


def home(request):
    result = _api_json(request, 'api/listings/discover?limit=8')
    return _render(request, 'home', listings=[_listing_view_model(listing) for listing in result.get('listings', [])[:8]], categories=HOME_CATEGORIES)


def properties(request):
    filter_keys = (
        'q', 'location', 'region', 'district', 'ward', 'neighborhood',
        'propertyType', 'transactionType', 'rentalMode', 'pricePeriod', 'currency',
        'minPrice', 'maxPrice', 'minBedrooms', 'maxBedrooms', 'minBathrooms',
        'minSize', 'maxSize', 'furnished', 'availableFrom', 'availableTo',
        'verificationStatus', 'sort', 'page',
    )
    filters = {key: request.GET.get(key, '').strip() for key in filter_keys}
    filters['amenities'] = request.GET.getlist('amenities')
    query_pairs = [(key, value) for key, value in filters.items() if value]
    query_pairs = [(key, value) for key, value in query_pairs if key != 'amenities']
    query_pairs.extend(('amenities', value) for value in filters['amenities'])
    query = urlencode(query_pairs)
    result = _api_json(request, f'api/listings/discover?{query}')
    pagination = result.get('pagination') or {'page': 1, 'total': len(result.get('listings', [])), 'totalPages': 0, 'hasPrevious': False, 'hasNext': False}
    base_query = [(key, value) for key, value in query_pairs if key != 'page']
    previous_query = urlencode([*base_query, ('page', pagination['page'] - 1)]) if pagination.get('hasPrevious') else ''
    next_query = urlencode([*base_query, ('page', pagination['page'] + 1)]) if pagination.get('hasNext') else ''
    return _render(
        request,
        'properties',
        listings=[_listing_view_model(listing) for listing in result.get('listings', [])],
        filters=filters,
        search_error=result.get('error'),
        pagination=pagination,
        previous_query=previous_query,
        next_query=next_query,
        amenity_options=DISCOVERY_AMENITIES,
    )


def location_guides(request, location_slug=None):
    destination_path = 'locations/'
    if location_slug:
        destination_path += f'{quote(location_slug, safe="-")}/'
    destination = _upstream_url(destination_path)
    query = request.META.get('QUERY_STRING')
    return HttpResponsePermanentRedirect(f'{destination}?{query}' if query else destination)


def property_detail(request, listing_id, listing_slug=None):
    result = _api_json(request, f'api/listings/{listing_id}/details')
    listing = result.get('listing')
    if not listing:
        raise Http404('Property not found')
    listing = _listing_view_model(listing)
    if request.path != listing['seo_path']:
        destination = listing['seo_path']
        query = request.META.get('QUERY_STRING')
        return HttpResponsePermanentRedirect(f'{destination}?{query}' if query else destination)
    description = re.sub(r'<[^>]*>', ' ', str(listing.get('description') or ''))
    description = re.sub(r'\s+', ' ', description).strip()[:160]
    listing_title = f"{listing.get('title') or 'Property details'} | Makazi Go"
    cover_url = listing.get('coverUrl') or '/assets/makazi-go-icon.png'
    image_url = request.build_absolute_uri(cover_url)
    sale_price = float(listing.get('salePrice') or 0)
    rental_price = float(listing.get('nightlyPrice') or listing.get('monthlyPrice') or listing.get('yearlyPrice') or 0)
    offer_price = sale_price if sale_price > 0 else rental_price if rental_price > 0 else None
    structured_data = {
        '@context': 'https://schema.org',
        '@type': 'RealEstateListing',
        'name': str(listing.get('title') or 'Property listing'),
        'description': description or f"Explore {listing.get('title') or 'this property'} on Makazi Go.",
        'url': request.build_absolute_uri(listing['seo_path']),
        'image': [image_url],
    }
    if listing.get('propertyType'):
        structured_data['category'] = str(listing['propertyType'])
    if offer_price:
        structured_data['offers'] = {
            '@type': 'Offer',
            'price': offer_price,
            'priceCurrency': str(listing.get('currency') or 'TZS').upper(),
            'url': request.build_absolute_uri(listing['seo_path']),
            'availability': 'https://schema.org/InStock',
        }
    locality = [listing.get('neighborhood'), listing.get('city'), listing.get('region')]
    if any(locality):
        structured_data['address'] = {
            '@type': 'PostalAddress',
            'addressLocality': str(listing.get('city') or listing.get('neighborhood') or ''),
            'addressRegion': str(listing.get('region') or ''),
            'addressCountry': 'TZ',
        }
        if listing.get('neighborhood'):
            structured_data['address']['streetAddress'] = str(listing['neighborhood'])
    structured_data_json = json.dumps(structured_data, separators=(',', ':'))
    for character, escaped in (('<', '\\u003c'), ('>', '\\u003e'), ('&', '\\u0026')):
        structured_data_json = structured_data_json.replace(character, escaped)
    return render(request, 'marketplace/property_detail.html', {
        'listing': listing,
        'media': result.get('media', []),
        'property_types': PROPERTY_TYPES,
        'canonical_url': request.build_absolute_uri(listing['seo_path']),
        'seo_title': listing_title,
        'seo_description': description or f"Explore {listing.get('title') or 'this property'} on Makazi Go.",
        'seo_image': image_url,
        'structured_data_json': structured_data_json,
    })


def agents(request):
    result = _api_json(request, 'api/agents')
    return _render(request, 'agents', agents=result.get('agents', []))


def agent_detail(request, agent_id):
    result = _api_json(request, f'api/agents/{agent_id}/profile')
    profile = result.get('profile')
    if not profile:
        raise Http404('Agent not found')
    posts = result.get('posts', [])
    for post in posts:
        post['seo_path'] = _listing_seo_path(post)
    return render(request, 'marketplace/agent_detail.html', {
        'profile': profile,
        'posts': posts,
        'property_types': PROPERTY_TYPES,
    })


def account(request):
    next_url = request.GET.get('next', '/')
    if not next_url.startswith('/') or next_url.startswith('//'):
        next_url = '/'
    return redirect(f'/login/?next={quote(next_url)}')


def login_page(request):
    next_url = request.GET.get('next', '/')
    if not next_url.startswith('/') or next_url.startswith('//'):
        next_url = '/'
    return render(request, 'marketplace/auth.html', {
        'mode': 'login',
        'next_url': next_url,
        'next_query': quote(next_url, safe=''),
        'google_signup_complete': request.GET.get('googleSignup') == '1',
        'property_types': PROPERTY_TYPES,
    })


def signup_page(request):
    next_url = request.GET.get('next', '/')
    if not next_url.startswith('/') or next_url.startswith('//'):
        next_url = '/'
    role = request.GET.get('role', 'tenant')
    if role not in {'tenant', 'agent'}:
        role = 'tenant'
    return render(request, 'marketplace/auth.html', {
        'mode': 'signup',
        'next_url': next_url,
        'next_query': quote(next_url, safe=''),
        'signup_role': role,
        'property_types': PROPERTY_TYPES,
    })


def tenant_dashboard(request):
    user = _api_json(request, 'api/auth/me').get('user')
    if not user:
        return redirect(f'/account/?next={quote("/account/dashboard/")}')
    roles = set(user.get('roles', []))
    if roles.intersection({'agent', 'property_owner', 'agency', 'developer'}):
        return redirect('/agent/')
    if 'tenant' not in roles:
        return redirect('/agent/')
    summary = _api_json(request, 'api/account/summary')
    bookings = _api_json(request, 'api/account/bookings').get('bookings', [])
    saved_listings = _api_json(request, 'api/account/saved-listings').get('listings', [])
    for booking in bookings:
        booking['seo_path'] = _listing_seo_path({
            'id': booking.get('listing_id'),
            'title': booking.get('title'),
        })
    saved_listings = [_listing_view_model(listing) for listing in saved_listings]
    return render(request, 'marketplace/tenant_dashboard.html', {
        'user': user,
        'summary': summary,
        'bookings': bookings,
        'saved_listings': saved_listings,
        'property_types': PROPERTY_TYPES,
    })


def agent_workspace(request):
    user = _api_json(request, 'api/auth/me').get('user')
    if not user:
        return redirect(f'/account/?next={quote("/agent/")}')
    roles = set(user.get('roles', []))
    if not roles.intersection({'agent', 'property_owner', 'agency', 'developer'}):
        return redirect('/account/dashboard/')
    listings = _api_json(request, 'api/host/listings').get('listings', [])
    summary = _api_json(request, 'api/agent/summary')
    bookings = _api_json(request, 'api/agent/bookings').get('bookings', [])
    invitations = _api_json(request, 'api/agent/invitations').get('invitations', [])
    return render(request, 'marketplace/agent_workspace.html', {
        'user': user,
        'is_property_owner': 'property_owner' in roles,
        'full_owner_workspace_url': f'{settings.MARKETPLACE_URL.rstrip("/")}/?view=owner',
        'listings': listings,
        'summary': summary,
        'bookings': bookings,
        'invitations': invitations,
        'property_types': PROPERTY_TYPES,
    })


@csrf_exempt
def api_proxy(request, api_path):
    target = _upstream_url(f'api/{api_path}')
    if request.META.get('QUERY_STRING'):
        target = f'{target}?{request.META["QUERY_STRING"]}'
    headers = {}
    for source, destination in (
        ('CONTENT_TYPE', 'Content-Type'),
        ('HTTP_ACCEPT', 'Accept'),
        ('HTTP_COOKIE', 'Cookie'),
        ('HTTP_AUTHORIZATION', 'Authorization'),
        ('HTTP_X_FORWARDED_FOR', 'X-Forwarded-For'),
        ('HTTP_X_FORWARDED_PROTO', 'X-Forwarded-Proto'),
        ('HTTP_X_CSRF_TOKEN', 'X-CSRF-Token'),
        ('HTTP_IDEMPOTENCY_KEY', 'Idempotency-Key'),
        ('HTTP_X_STAYNEST_GUEST', 'X-StayNest-Guest'),
    ):
        value = request.META.get(source)
        if value:
            headers[destination] = value
    body = request.body if request.method not in {'GET', 'HEAD'} else None
    upstream_request = Request(target, data=body, headers=headers, method=request.method)
    try:
        upstream = build_opener(_NoRedirect()).open(upstream_request, timeout=30)
    except HTTPError as error:
        upstream = error
    except (URLError, TimeoutError, OSError):
        return JsonResponse({'error': 'Marketplace services are temporarily unavailable.'}, status=502)
    response = HttpResponse(upstream.read(), status=upstream.status)
    for header in ('Content-Type', 'Set-Cookie', 'Location', 'Cache-Control', 'Retry-After', 'X-Request-Id'):
        value = upstream.headers.get(header)
        if value:
            response[header] = value
    return response


@csrf_exempt
def media_proxy(request, media_path):
    if request.method not in {'GET', 'HEAD'}:
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    headers = {}
    for source, destination in (
        ('HTTP_RANGE', 'Range'),
        ('HTTP_IF_NONE_MATCH', 'If-None-Match'),
        ('HTTP_IF_MODIFIED_SINCE', 'If-Modified-Since'),
    ):
        value = request.META.get(source)
        if value:
            headers[destination] = value
    try:
        upstream = urlopen(Request(_upstream_url(f'media/{media_path}'), headers=headers, method=request.method), timeout=20)
    except HTTPError as error:
        upstream = error
    except (URLError, TimeoutError, OSError):
        return HttpResponse(status=502)
    response = StreamingHttpResponse(_stream_response(upstream), status=upstream.status)
    response._resource_closers.append(upstream.close)
    for header in ('Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges', 'Cache-Control', 'Last-Modified', 'ETag'):
        value = upstream.headers.get(header)
        if value:
            response[header] = value
    return response

def vendor_proxy(request, asset_path):
    allowed_assets = {
        'leaflet.js', 'leaflet.css', 'images/layers.png', 'images/layers-2x.png',
        'images/marker-icon.png', 'images/marker-icon-2x.png', 'images/marker-shadow.png',
    }
    if asset_path not in allowed_assets:
        raise Http404('Vendor asset not found')
    try:
        with urlopen(Request(_upstream_url(f'vendor/{asset_path}')), timeout=8) as upstream:
            response = HttpResponse(upstream.read(), content_type=upstream.headers.get_content_type())
            response['Cache-Control'] = 'public, max-age=86400'
            return response
    except (HTTPError, URLError, TimeoutError, OSError):
        return HttpResponse(status=502)

def _stream_response(upstream):
    try:
        while chunk := upstream.read(64 * 1024):
            yield chunk
    finally:
        upstream.close()


def health(request):
    return JsonResponse({'ok': True, 'service': 'makazi-go-django-marketplace'})
