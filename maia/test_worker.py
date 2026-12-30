import math
import random
import unittest
from worker import choose_move

FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"


class WorkerTests(unittest.TestCase):
    def test_prediction_uses_self_and_opponent_conditioning(self):
        def predict(model, prepared, fen, elo, opponent):
            self.assertEqual((fen, elo, opponent), (FEN, 1400, 1800))
            return {"e2e4": 0.8, "d2d4": 0.2}, 0.5
        self.assertEqual(choose_move(FEN, 1400, 1800, predict, None, None, random.Random(42), "top"), "e2e4")

    def test_sampling_is_seed_reproducible_and_can_select_non_top_moves(self):
        predict = lambda *args: ({"e2e4": 0.6, "d2d4": 0.4}, 0.5)
        def trials():
            rng = random.Random(42)
            return [choose_move(FEN, 1400, 1400, predict, None, None, rng) for _ in range(20)]
        self.assertEqual(trials(), trials())
        self.assertEqual(set(trials()), {"e2e4", "d2d4"})

    def test_invalid_position_skill_and_distribution_fail(self):
        rng = random.Random(42)
        for fen, skill, moves in [("bad", 1400, {"e2e4": 1}), (FEN, 0, {"e2e4": 1}), (FEN, 1400, {}), (FEN, 1400, {"e2e4": 0}), (FEN, 1400, {"e2e4": math.nan}), (FEN, 1400, {"e2e4": -0.1})]:
            with self.subTest(fen=fen, skill=skill, moves=moves), self.assertRaises(ValueError):
                choose_move(fen, skill, 1400, lambda *args: (moves, 0.5), None, None, rng)


if __name__ == "__main__":
    unittest.main()
