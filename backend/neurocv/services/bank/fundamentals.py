"""Original computer-science fundamentals for software roles: data structures and algorithms, OOP, DBMS,
operating systems and computer networks. Common in campus and fresher interviews. Difficulty: 1 easy, 2 standard, 3 hard."""

from neurocv.services.bank.schema import q

T = "technical"

DSA = [
    q("swe-t-array-vs-linked-list", "swe", T, 1,
      "Compare arrays and linked lists. When would you choose each?",
      [("Memory layout", "contiguous|next to each other|pointer|node|next reference"),
       ("Index access cost", "random access|index|o(1) access|o(n) access|traverse"),
       ("Insert and delete cost", "insert|delete|shift|o(n) insert|o(1) insert"),
       ("Cache friendliness", "cache|locality|memory overhead|extra memory"),
       ("Choosing between them", "choose|prefer|use an array when|use a linked list when|depends")],
      ["Think about how each one is stored in memory.", "What does it cost to insert in the middle of each?"],
      "An array stores elements in contiguous memory, so index access is O(1) and it is cache friendly, but an insert or delete in the middle "
      "has to shift elements, which is O(n). A linked list stores nodes joined by a next pointer: insert and delete at a known node are O(1), "
      "but access by index means you traverse from the head, O(n), with extra memory per node and poor locality. Prefer an array when you mostly "
      "read by index; use a linked list when you insert and delete often at known positions.",
      probes=[("Cache friendliness", "Why can an array beat a linked list in practice even when the big-O is the same?")],
      mis=[("linked list access is o(1)|linked lists have fast random access", "Reaching the k-th node of a linked list means walking k nodes: O(n).")]),
    q("swe-t-stack-queue", "swe", T, 1,
      "What is the difference between a stack and a queue? Give a real use for each.",
      [("Stack is LIFO", "lifo|last in first out|last in, first out|push and pop|top of the stack"),
       ("Queue is FIFO", "fifo|first in first out|first in, first out|enqueue|dequeue"),
       ("Stack use case", "undo|call stack|function call|backtrack|parenthes|browser back|recursion"),
       ("Queue use case", "bfs|breadth|task queue|job queue|scheduling|printer|buffer|request"),
       ("Operation cost", "o(1)|constant time")],
      ["Think about which element comes out first.", "Where does your browser's back button or a print queue fit?"],
      "A stack is LIFO, last in first out: push and pop work on the top of the stack, as in undo, the function call stack, or matching "
      "parentheses. A queue is FIFO, first in first out: enqueue at the back and dequeue at the front, as in BFS, a job queue or a printer buffer. "
      "Both operations are O(1) with an array or linked list.",
      probes=[("Queue is FIFO", "How would you build a queue using two stacks?")]),
    q("swe-t-binary-search", "swe", T, 1,
      "How does binary search work, what does it need, and what is its time complexity?",
      [("Sorted input", "sorted|ordered|monoton"),
       ("Halving the range", "middle|mid|half|halve|discard half"),
       ("Logarithmic time", "o(log n)|log n|logarithmic"),
       ("Boundaries and termination", "low|high|left|right|boundar|off by one|overflow|loop ends")],
      ["What must be true about the data first?", "How much of the range is left after each step?"],
      "Binary search needs sorted input. Compare the target with the middle element and discard half of the range each step, moving the low or "
      "high boundary, so it takes O(log n) time. Get the boundaries right: stop when low passes high, avoid off by one errors, and compute mid "
      "as low + (high - low) / 2 to avoid overflow.",
      probes=[("Boundaries and termination", "How would you change it to find the first occurrence of a repeated value?")],
      mis=[("works on any array|does not need to be sorted|doesn't need to be sorted", "Binary search only works when the data is sorted.")]),
    q("swe-t-sorting", "swe", T, 2,
      "Compare merge sort and quick sort. Which would you use, and when?",
      [("Divide and conquer", "divide and conquer|split|partition|merge the halves|recursive"),
       ("Average time", "o(n log n)|n log n"),
       ("Quick sort worst case", "o(n^2)|n^2|n squared|worst case|bad pivot|already sorted"),
       ("Extra memory", "extra memory|extra space|o(n) space|in place|in-place"),
       ("Stability", "stable|stability|equal elements|relative order")],
      ["How does each one split the work?", "What can go wrong with a bad pivot?"],
      "Both use divide and conquer. Merge sort splits the array, sorts both halves recursively and merges them: always O(n log n), stable, "
      "but needs O(n) extra memory. Quick sort picks a pivot and partitions in place: O(n log n) on average and fast in practice, but the worst "
      "case is O(n^2) with a bad pivot, for example on already sorted input, and it is not stable. Use merge sort for stability or linked lists; "
      "use quick sort with a random pivot for in-memory arrays.",
      probes=[("Stability", "Why does stability matter when you sort records by a second key?")]),
    q("swe-t-bfs-dfs", "swe", T, 2,
      "Explain BFS and DFS on a graph. When would you use each?",
      [("BFS uses a queue", "bfs|breadth first|breadth-first|queue|level by level|level order"),
       ("DFS uses a stack or recursion", "dfs|depth first|depth-first|stack|recursion|recursive|backtrack"),
       ("Shortest path in unweighted graphs", "shortest path|fewest edges|unweighted"),
       ("Visited set", "visited|mark|cycle|infinite loop"),
       ("Complexity", "o(v + e)|o(v+e)|vertices and edges|v + e")],
      ["Which data structure does each one use?", "What happens on a graph with cycles?"],
      "BFS (breadth first) explores level by level with a queue, so it finds the shortest path, meaning fewest edges, in an unweighted graph. "
      "DFS (depth first) goes deep using a stack or recursion and backtracks; it suits cycle detection, topological sort and exploring all paths. "
      "Both keep a visited set so cycles don't cause an infinite loop, and both run in O(V + E) for vertices and edges.",
      probes=[("Shortest path in unweighted graphs", "What would you use instead if the edges had weights?")]),
    q("swe-t-dynamic-programming", "swe", T, 2,
      "What is dynamic programming? Explain it with an example.",
      [("Overlapping subproblems", "overlapping subproblem|same subproblem|repeated|recomputed"),
       ("Optimal substructure", "optimal substructure|built from smaller|smaller subproblem|subproblem"),
       ("Memoization or tabulation", "memoiz|memoris|memois|tabulation|bottom up|top down|table|cache the result"),
       ("Concrete example", "fibonacci|knapsack|coin change|longest common|climbing stairs|edit distance"),
       ("Complexity gain", "exponential|polynomial|o(n)|o(2^n)|time and space")],
      ["What happens if you compute Fibonacci with plain recursion?", "How can you avoid solving the same subproblem twice?"],
      "Dynamic programming solves problems with overlapping subproblems and optimal substructure: the answer is built from smaller subproblem "
      "answers. Plain recursive Fibonacci recomputes the same values and is exponential, O(2^n). With memoization (top down) or tabulation "
      "(bottom up) each subproblem is solved once and stored in a table, giving O(n) time; the trade-off is extra space.",
      probes=[("Optimal substructure", "How do you decide what the state of the table should be?")]),
    q("swe-t-recursion", "swe", T, 1,
      "What is recursion? What can go wrong, and how do you avoid it?",
      [("Base case", "base case|stopping condition|terminat"),
       ("Smaller subproblem", "calls itself|smaller|subproblem|reduce"),
       ("Call stack", "call stack|stack frame|stack memory"),
       ("Stack overflow", "stack overflow|too deep|infinite recursion|recursion limit"),
       ("Iterative alternative", "iterative|loop|tail recursion|explicit stack|memoiz")],
      ["Every recursive function needs a way to stop. What is it called?", "Where are the pending calls stored?"],
      "A recursive function calls itself on a smaller subproblem until it reaches a base case. Each call adds a stack frame to the call stack, "
      "so a missing base case gives infinite recursion, and very deep input can cause a stack overflow. Avoid it with a correct base case, "
      "an iterative loop or an explicit stack, tail recursion where the language optimises it, or memoization for repeated calls.",
      probes=[("Iterative alternative", "How would you rewrite a recursive tree traversal without recursion?")]),
    q("swe-t-heap-top-k", "swe", T, 2,
      "How would you find the k largest numbers in a very large list? Compare approaches.",
      [("Sort everything", "sort|o(n log n)"),
       ("Min-heap of size k", "min heap|min-heap|heap of size k|priority queue"),
       ("Heap complexity", "o(n log k)|n log k"),
       ("Quickselect", "quickselect|quick select|partition|o(n) average"),
       ("Streaming or memory", "stream|memory|does not fit|doesn't fit|one pass")],
      ["The simplest idea is to sort. What does that cost?", "Can you keep only k items at a time?"],
      "Sorting everything works but costs O(n log n). Better, keep a min-heap of size k (a priority queue): for each number, if it beats the "
      "smallest in the heap, replace it. That is O(n log k) time and O(k) memory, and works in one pass over a stream that does not fit in memory. "
      "Quickselect partitions around a pivot for O(n) average time but needs all the data in memory.",
      probes=[("Streaming or memory", "The numbers arrive as an endless stream. Which approach still works?")]),
]

OOP = [
    q("swe-t-oop-pillars", "swe", T, 1,
      "Explain the four pillars of object-oriented programming with an example.",
      [("Encapsulation", "encapsulat|hide the data|private field|getter|setter|data hiding"),
       ("Abstraction", "abstraction|abstract|hide the detail|hiding complexity|interface"),
       ("Inheritance", "inherit|subclass|child class|parent class|base class|extends|is-a"),
       ("Polymorphism", "polymorphism|polymorphic|same method|override|overload|many forms"),
       ("Concrete example", "example|bank account|shape|animal|vehicle|employee")],
      ["Name all four, then show them on one small example.", "Try a Shape or BankAccount class."],
      "Encapsulation keeps data and the methods that change it together and hides the data behind private fields, as in a BankAccount whose "
      "balance changes only through deposit and withdraw. Abstraction exposes what an object does while hiding the detail of how. "
      "Inheritance lets a child class reuse a parent class, for example SavingsAccount extends Account (an is-a relationship). "
      "Polymorphism means one call works in many forms: shape.area() runs the right override for a Circle or a Square.",
      probes=[("Abstraction", "How is abstraction different from encapsulation?")]),
    q("swe-t-abstract-interface", "swe", T, 2,
      "What is the difference between an abstract class and an interface? When would you use each?",
      [("Abstract class can hold state and code", "abstract class|shared code|common code|fields|state|constructor|partial implementation"),
       ("Interface is a contract", "interface|contract|capability|can-do|method signature"),
       ("Multiple inheritance", "multiple interfaces|implement several|implement many|only one class|single inheritance|extend one"),
       ("When to choose which", "related classes|unrelated classes|choose|prefer|use an interface when|use an abstract class when")],
      ["Think about what each one is allowed to contain.", "How many of each can one class extend or implement?"],
      "An abstract class is a partial implementation: it can hold state, fields, a constructor and shared code for related classes, but a class "
      "can extend only one (single inheritance in Java or C#). An interface is a contract of method signatures describing a capability; a class "
      "can implement several. Use an abstract class when related classes share common code, and an interface when unrelated classes need the "
      "same capability, such as Comparable.",
      alts=["Mentioning that modern Java interfaces can have default methods is a good nuance."]),
    q("swe-t-overload-override", "swe", T, 1,
      "What is the difference between method overloading and method overriding?",
      [("Overloading", "overload|same name different parameters|different signature|different arguments"),
       ("Overriding", "overrid|subclass|child class|redefine|same signature"),
       ("Compile time vs run time", "compile time|compile-time|static|run time|runtime|dynamic dispatch|late binding"),
       ("Example", "example|add(int|print|area|speak|sound")],
      ["Which one happens inside one class, and which needs a subclass?", "When is the method to call decided for each?"],
      "Overloading means the same name with different parameters in one class, like add(int, int) and add(double, double); the compiler "
      "picks the version at compile time. Overriding means a subclass redefines a parent method with the same signature, like Dog overriding "
      "speak(); the version is chosen at run time through dynamic dispatch, which is runtime polymorphism.",
      probes=[("Compile time vs run time", "If a Dog is stored in an Animal variable, whose speak() runs, and why?")]),
    q("swe-t-solid", "swe", T, 3,
      "Explain the SOLID principles. Pick one and show how breaking it causes problems.",
      [("Single responsibility", "single responsibility|one reason to change|one responsibility"),
       ("Open/closed", "open closed|open/closed|open for extension|closed for modification"),
       ("Liskov substitution", "liskov|substitut|subtype"),
       ("Interface segregation", "interface segregation|small interfaces|focused interfaces|fat interface"),
       ("Dependency inversion", "dependency inversion|depend on abstraction|dependency injection|inject")],
      ["Go letter by letter: S, O, L, I, D.", "Pick a class you know that does too much."],
      "Single responsibility: a class has one reason to change. Open/closed: open for extension, closed for modification. Liskov substitution: "
      "a subtype must work wherever its parent is expected. Interface segregation: prefer small focused interfaces over a fat interface. "
      "Dependency inversion: depend on abstractions, usually through dependency injection. Breaking single responsibility, for example a "
      "ReportService that also formats emails and saves files, means any change risks breaking unrelated features and makes testing hard.",
      probes=[("Liskov substitution", "Why is Square extending Rectangle a classic Liskov problem?")]),
]

ALL = DSA + OOP
