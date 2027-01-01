define config.name = _("Star Lantern")
define gui.about = _("A short demo about wishes, lanterns, and the sea.")
define build.name = "StarLantern"
define config.version = "1.0"

init python:
    def format_wish(text):
        """
        This docstring is not dialogue and must never be extracted.
        """
        return "[demo] " + text
