"""Mock the planner and reviewer separately from the browser action stream."""
def mock_goals(worker,kind):
    worker.evaluate(r"""kind=>{
      const actionFetch=self.fetch;
      self.fetch=async(url,opts)=>{
        const body=JSON.parse(opts.body);
        if(body.tools)return actionFetch(url,opts);
        const data=JSON.parse(body.messages[1].content);
        const result=data.evidence?{refs:[data.evidence.at(-1).lines[0]?.[0]||0]}:
          {goals:[{goal:"Objetivo de prueba",kind}]};
        const delta={content:JSON.stringify(result)};
        return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
      };
    }""",kind)
