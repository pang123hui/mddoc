using MdDocPrototype;
int checks=0;void Check(bool ok){if(!ok)throw new Exception("Failed check "+checks);checks++;}void Reject(Action action){try{action();}catch(IOException){checks++;return;}throw new Exception("Expected rejection");}
long time=100;var tickets=new DropTickets(()=>time,60);var paths=new[]{"C:\\synthetic.md"};var id=tickets.Register(1,paths);paths[0]="C:\\changed.md";Check(tickets.Consume(id,1).Single()=="C:\\synthetic.md");Reject(()=>tickets.Consume(id,1));Reject(()=>tickets.Consume(new string('A',48),1));
id=tickets.Register(1,paths);Reject(()=>tickets.Consume(id,2));Reject(()=>tickets.Consume(id,1));
id=tickets.Register(2,paths);time+=60;Reject(()=>tickets.Consume(id,2));
id=tickets.Register(3,paths);tickets.Clear();Reject(()=>tickets.Consume(id,3));
Reject(()=>tickets.Register(1,Array.Empty<string>()));Reject(()=>tickets.Register(1,Enumerable.Repeat("C:\\x.md",21).ToArray()));Reject(()=>tickets.Register(1,new[]{""}));Reject(()=>tickets.Register(1,new[]{"x\0y"}));Reject(()=>tickets.Register(1,new[]{new string('x',4097)}));
var ids=Enumerable.Range(0,20).Select(_=>tickets.Register(4,paths)).ToArray();Check(ids.Distinct().Count()==20);Reject(()=>tickets.Register(4,paths));time+=61;Check(tickets.Register(4,paths).Length==48);
Console.WriteLine($"DropTickets {checks} checks passed.");
