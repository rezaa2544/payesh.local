import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_app/src/pulse/d2.dart';

import 'pulse_170_test.dart' show boot, size;

void main() {
  for (final width in [400.0, 759.0, 760.0, 980.0, 1366.0]) {
    testWidgets('dashboard grid aligns all rows at $width', (tester) async {
      tester.view.physicalSize = Size(width, 1600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: SingleChildScrollView(
                child: D2Grid(
                  rows: [
                    for (var i = 0; i < 3; i++)
                      (
                        SizedBox(key: Key('a$i'), height: 60.0 + i * 10),
                        SizedBox(key: Key('b$i'), height: 100.0 + i * 10),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      Rect rect(String key) => tester.getRect(find.byKey(Key(key)));
      final first = rect('a0');
      for (var i = 0; i < 3; i++) {
        final a = rect('a$i');
        final b = rect('b$i');
        expect(a.left, closeTo(first.left, 0.01));
        expect(a.right, closeTo(first.right, 0.01));
        if (width >= D2Grid.breakpoint) {
          expect(a.width, closeTo(b.width, 0.01));
          expect(a.left - b.right, closeTo(14, 0.01));
          expect(a.top, closeTo(b.top, 0.01));
          expect(a.bottom, closeTo(b.bottom, 0.01));
        } else {
          expect(a.width, closeTo(width, 0.01));
          expect(b.width, closeTo(width, 0.01));
          expect(b.top - a.bottom, closeTo(14, 0.01));
        }
      }
      expect(tester.takeException(), isNull);
    });
  }

  for (final width in [400.0, 1000.0, 1366.0]) {
    testWidgets('real manager cards share column edges at $width', (
      tester,
    ) async {
      await size(tester, width, 2200);
      await boot(tester, 'manager');
      Rect rect(String key) => tester.getRect(find.byKey(Key(key)));
      final hero = rect('pulse-hero');
      final week = rect('dash-week');
      for (final key in ['dash-away', 'dash-coverage']) {
        final card = rect(key);
        expect(card.left, closeTo(hero.left, 0.01));
        expect(card.right, closeTo(hero.right, 0.01));
      }
      for (final key in ['dash-recent', 'dash-rooms']) {
        final card = rect(key);
        expect(card.left, closeTo(week.left, 0.01));
        expect(card.right, closeTo(week.right, 0.01));
      }
      expect(tester.takeException(), isNull);
    });
  }
}
