"""Draw simplified SVG outlines of Mexico's states for the web dashboard from the packaged INEGI polygons."""

import gzip
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "backend/data/mexico-states.ndjson.gz"
OUTPUT = ROOT / "web/src/data/mexico-map"
NATIONAL_WIDTH = 1000
STATE_SIZE = 400
# Remote islands would shrink the mainland, so outlines omit them. Station counts still use the full polygons.
REMOTE_DEGREES = 0.6
REMOTE_AREA_SHARE = 0.05


def area(ring):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))) / 2


def box(points):
    xs, ys = zip(*points)
    return min(xs), min(ys), max(xs), max(ys)


def nearby(polygons):
    main = max(polygons, key=lambda polygon: area(polygon[0]))
    west, south, east, north = box(main[0])

    def keep(polygon):
        w, s, e, n = box(polygon[0])
        gap = max(west - e, w - east, south - n, s - north)
        return gap < REMOTE_DEGREES or area(polygon[0]) > REMOTE_AREA_SHARE * area(main[0])

    return [polygon for polygon in polygons if keep(polygon)]


def simplify(points, tolerance):
    """Douglas-Peucker on an open line. Keeps both ends."""
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        (ax, ay), (bx, by) = points[first], points[last]
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        worst, index = tolerance * tolerance, None
        for i in range(first + 1, last):
            px, py = points[i][0] - ax, points[i][1] - ay
            t = max(0, min(1, (px * dx + py * dy) / length)) if length else 0
            distance = (px - t * dx) ** 2 + (py - t * dy) ** 2
            if distance > worst:
                worst, index = distance, i
        if index is not None:
            keep.add(index)
            stack += [(first, index), (index, last)]
    return [points[i] for i in sorted(keep)]


def simplify_ring(ring, owners, tolerance):
    """Simplify between border junctions, so neighboring states keep identical shared borders."""
    ring = ring[:-1]
    count = len(ring)
    anchors = [i for i in range(count) if owners[ring[i]] != owners[ring[i - 1]]
               or owners[ring[i]] != owners[ring[(i + 1) % count]]]
    if len(anchors) < 2:
        start = min(range(count), key=lambda i: ring[i])
        far = max(range(count), key=lambda i: math.dist(ring[i], ring[start]))
        anchors = sorted({start, far})
    result = []
    for start, end in zip(anchors, anchors[1:] + [anchors[0] + count]):
        arc = [ring[i % count] for i in range(start, end + 1)]
        backwards = arc[0] > arc[-1]
        line = simplify(arc[::-1] if backwards else arc, tolerance)
        result += (line[::-1] if backwards else line)[:-1]
    return result


def projection(points, size, by_width=False):
    west, south, east, north = box(points)
    shrink = math.cos(math.radians((south + north) / 2))
    width, height = (east - west) * shrink, north - south
    scale = size / (width if by_width else max(width, height))
    # x = (longitude - west) * scaleX, y = (north - latitude) * scaleY
    return {
        "width": round(width * scale, 1), "height": round(height * scale, 1),
        "west": west, "north": north, "scaleX": scale * shrink, "scaleY": scale,
    }


def outline(polygons, view, owners, tolerance, minimum_area):
    degrees = tolerance / view["scaleY"]
    path = ""
    for polygon in polygons:
        for ring in polygon:
            if area(ring) * view["scaleX"] * view["scaleY"] < minimum_area:
                continue
            drawn = []
            for x, y in simplify_ring(ring, owners, degrees):
                point = (round((x - view["west"]) * view["scaleX"], 1),
                         round((view["north"] - y) * view["scaleY"], 1))
                if not drawn or drawn[-1] != point:
                    drawn.append(point)
            if len(drawn) > 2:
                path += "M" + "L".join(f"{x:g} {y:g}" for x, y in drawn) + "Z"
    return path


def write(name, data):
    (OUTPUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    states = []
    owners = {}
    with gzip.open(SOURCE, "rt", encoding="utf-8") as source:
        for line in source:
            feature = json.loads(line)
            code = feature["properties"]["code"]
            polygons = [[[tuple(point) for point in ring] for ring in polygon]
                        for polygon in feature["geometry"]["coordinates"]]
            for polygon in polygons:
                for ring in polygon:
                    for point in ring:
                        owners[point] = owners.get(point, frozenset()) | {code}
            states.append((code, nearby(polygons)))

    OUTPUT.mkdir(parents=True, exist_ok=True)
    everything = [point for _, polygons in states for polygon in polygons for point in polygon[0]]
    national = projection(everything, NATIONAL_WIDTH, by_width=True)
    write("national.json", {**national, "states": [
        {"code": code, "path": outline(polygons, national, owners, 0.6, 2)} for code, polygons in states]})
    for code, polygons in states:
        view = projection([point for polygon in polygons for point in polygon[0]], STATE_SIZE)
        write(f"{code}.json", {**view, "path": outline(polygons, view, owners, 0.5, 1)})
    print(f"Drew {len(states)} states in {OUTPUT.relative_to(ROOT)}")
