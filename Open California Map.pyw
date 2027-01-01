"""Private Windows entry point. Configure this folder and open its live file map."""
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parent / 'mapfresh'))
from helper import serve

serve(open_map=True)
