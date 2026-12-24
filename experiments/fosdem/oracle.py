"""Read only the FOSDEM XML feed. Emit reference instants and slot masks to Node."""

from datetime import datetime, timedelta, timezone
import json
import sys
import xml.etree.ElementTree as ET


def milliseconds(instant):
    return int(instant.timestamp()) * 1000


def reference(xml):
    root = ET.fromstring(xml)
    events = {}
    rooms = {}
    for room in root.findall('day/room'):
        name = room.attrib['name']
        for item in room.findall('event'):
            key = item.attrib['id']
            if key in events or name != item.findtext('room'):
                raise ValueError('Duplicate XML event ID or inconsistent room')
            start = datetime.fromisoformat(item.findtext('date'))
            if start.utcoffset() != timedelta(hours=1):
                raise ValueError('Expected the explicit Brussels winter offset in XML')
            hours, minutes = map(int, item.findtext('duration').split(':'))
            end = start + timedelta(hours=hours, minutes=minutes)
            if end <= start:
                raise ValueError('Expected a positive XML duration')
            events[key] = [name, milliseconds(start), milliseconds(end)]
            rooms.setdefault(name, []).append((start, end))

    days = {}
    for day in root.findall('day'):
        date = day.attrib['date']
        base = datetime.fromisoformat(date).replace(tzinfo=timezone.utc)
        # The assumed local 09:00–18:00 shift is 08:00–17:00 UTC on both dates.
        opening = base + timedelta(hours=8)
        closing = base + timedelta(hours=17)
        days[date] = {}
        for duration in (15, 30, 45, 60, 90, 120, 180):
            length = timedelta(minutes=duration)
            starts = [base + timedelta(minutes=15*i) for i in range(96)]
            # Direct comparisons against original event endpoints, without
            # merging intervals, rounding, or consulting the iCalendar file.
            blocked = {
                name: [any(start < t + length and t < end for start, end in events_in_room)
                       for t in starts]
                for name, events_in_room in rooms.items()
            }
            days[date][duration] = {
                'inside': [opening <= t and t + length <= closing for t in starts],
                'blocked': blocked,
            }
    return {'events': events, 'days': days}


if __name__ == '__main__':
    json.dump(reference(sys.stdin.buffer.read()), sys.stdout, separators=(',', ':'))
