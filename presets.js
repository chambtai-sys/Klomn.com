// Klomn.com playground presets — every example runs on the Klomn 2.0
// engine (and in CPython). The test suite executes each one, so a preset
// can never silently rot.

export const PRESETS = [
  {
    id: 'basics',
    title: 'Basics',
    code: `# Welcome to Klomn — Python-flavoured code, running in your browser.

def greet(name):
    return f"Hello, {name}!"

print(greet("Perseu"))
print(greet("Jules"))

total = 0
for i in range(1, 6):
    total += i
    print(i, "*" * i)
print("sum 1..5 =", total)
`,
  },
  {
    id: 'fibonacci',
    title: 'Fibonacci',
    code: `# Fibonacci, three ways.

def fib_recursive(n):
    if n < 2:
        return n
    return fib_recursive(n - 1) + fib_recursive(n - 2)


def fib_iterative(n):
    a, b = 0, 1
    result = []
    for _ in range(n):
        result.append(a)
        a, b = b, a + b
    return result


print("recursive fib(15) =", fib_recursive(15))
print("first 12:", fib_iterative(12))
print("squares of evens:", [x * x for x in range(10) if x % 2 == 0])
`,
  },
  {
    id: 'closures',
    title: 'Closures',
    code: `# Closures: functions that remember their environment.

def make_counter(start=0):
    count = start

    def bump(by=1):
        nonlocal count
        count += by
        return count

    return bump


def multiplier(factor):
    return lambda x: x * factor


counter = make_counter(10)
print(counter())
print(counter(5))
print(counter())

double = multiplier(2)
triple = multiplier(3)
print([double(x) for x in range(5)])
print([triple(x) for x in range(5)])
`,
  },
  {
    id: 'lists',
    title: 'Lists & comprehensions',
    code: `# Lists, slicing, comprehensions and sorting.

numbers = [5, 2, 9, 1, 7, 2, 8]
print("sorted:", sorted(numbers))
print("unique sorted:", sorted(set(numbers)))
print("reversed:", numbers[::-1])
print("middle slice:", numbers[2:5])

evens = [x for x in numbers if x % 2 == 0]
print("evens:", evens)
print("squares:", [x ** 2 for x in range(1, 8)])

words = ["klomn", "python", "jules", "pawops", "browser"]
by_length = sorted(words, key=len)
print("by length:", by_length)
print("longest:", max(words, key=len))
print("joined:", ", ".join(words))
`,
  },
  {
    id: 'primes',
    title: 'Primes (sieve)',
    code: `# Sieve of Eratosthenes — primes up to 100.

def primes_up_to(limit):
    sieve = [True] * (limit + 1)
    sieve[0] = sieve[1] = False
    for i in range(2, int(limit ** 0.5) + 1):
        if sieve[i]:
            for multiple in range(i * i, limit + 1, i):
                sieve[multiple] = False
    return [n for n, is_prime in enumerate(sieve) if is_prime]


primes = primes_up_to(100)
print(len(primes), "primes up to 100")
print(primes)
print("sum:", sum(primes))
`,
  },
  {
    id: 'dicts',
    title: 'Dicts & data',
    code: `# Dicts, ranking and a mini data tour.

scores = {"Perseu": 98, "Q": 87, "Flash": 92, "Musei": 95}

ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
for place, (name, score) in enumerate(ranked, 1):
    print(f"{place}. {name:<8} {score}")

average = sum(scores.values()) / len(scores)
print(f"average: {average:.1f}")

passed = {name: score for name, score in scores.items() if score >= 90}
print("90+ club:", sorted(passed.keys()))

words = "the quick brown fox jumps over the lazy dog".split()
lengths = {word: len(word) for word in words}
longest = max(lengths, key=lambda word: lengths[word])
print(f"longest word: {longest} ({lengths[longest]} letters)")
`,
  },
  {
    id: 'classes',
    title: 'Classes',
    code: `# Classes, inheritance and super().

class Animal:
    def __init__(self, name):
        self.name = name

    def speak(self):
        return f"{self.name} makes a sound"

    def __repr__(self):
        return f"Animal({self.name!r})"


class Cat(Animal):
    def __init__(self, name, lives=9):
        super().__init__(name)
        self.lives = lives

    def speak(self):
        return super().speak() + " — meow!"


class Counter:
    def __init__(self, start=0):
        self.value = start

    def bump(self, by=1):
        self.value += by
        return self.value

    def __str__(self):
        return f"Counter({self.value})"


mimi = Cat("Mimi")
print(mimi.speak())
print(f"{mimi.name} has {mimi.lives} lives")
print("is an Animal:", isinstance(mimi, Animal))

counter = Counter(10)
counter.bump()
counter.bump(5)
print(counter)
`,
  },
  {
    id: 'fstrings',
    title: 'f-strings & formatting',
    code: `# f-strings: expressions, !r and format specs.

name = "Klomn"
version = 2.0
pi = 3.14159265358979

print(f"{name} {version:.1f} runs in your browser")
print(f"pi ≈ {pi:.4f}")
print(f"{name!r} has {len(name)} letters")
print(f"{255:#x} {255:#b} {255:08d}")

for i in range(1, 6):
    print(f"{i:>2} squared = {i * i:>3}   cubed = {i ** 3:>4}")

ratio = 17 / 23
print(f"17/23 = {ratio:.2%}")
`,
  },
  {
    id: 'try-except',
    title: 'try / except',
    code: `# Exceptions: try, except, else, finally and raise.

def safe_divide(a, b):
    try:
        result = a / b
    except ZeroDivisionError:
        return "cannot divide by zero"
    else:
        return f"{a} / {b} = {result}"
    finally:
        print(f"  (tried {a} / {b})")


print(safe_divide(10, 2))
print(safe_divide(10, 0))

scores = {"Perseu": 98}
try:
    print(scores["Jules"])
except KeyError as error:
    print("missing key:", error)

try:
    raise ValueError("something went wrong on purpose")
except ValueError as error:
    print("caught:", error)
`,
  },
];

export function presetById(id) {
  return PRESETS.find((preset) => preset.id === id) ?? null;
}
