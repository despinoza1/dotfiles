# Working Directory

Shell commands already execute in current working directory (`<cwd>`).
Never prefix a command with `cd` into the current working directory -- neither `cd /home/path/to/project &&` nor `cd $(pwd) &&`.
Just run the command directly.
